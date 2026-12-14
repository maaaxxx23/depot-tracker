// Von Hand erfasstes Depot (für alle ohne comdirect): Aus den Eingaben entsteht dasselbe
// RawPortfolio-Format, mit dem auch die comdirect-Daten durch die App laufen – Dashboard,
// Chart, Vergleich und „Was steckt drin“ funktionieren damit unverändert. Die Kurse holt
// die App über die ISIN von Yahoo. Alles hier ist rein (ohne Netzwerk und Speicher).

import type { RawInstrument, RawPortfolio, RawTransaction } from '../comdirect/portfolio';
import { pointAt } from '../market/yahoo';
import type { Instrument, PricePoint } from '../types';

export interface ManualPosition {
  isin: string;
  name: string;
  kind: Instrument['kind'];
  /** Stückzahl heute */
  quantity: number;
  /** Was der Bestand beim Kauf insgesamt gekostet hat, in Euro; null = unbekannt */
  buyValue: number | null;
  /** Kaufdatum (YYYY-MM-DD); zählt nur zusammen mit buyValue, sonst null */
  buyDate: string | null;
}

const TYPE_OF_KIND: Record<Instrument['kind'], string> = { ETF: 'ETF', Aktie: 'SHARE', Sonstige: 'OTHER' };
const KIND_OF_TYPE: Record<string, Instrument['kind']> = { ETF: 'ETF', SHARE: 'Aktie' };

/** Baut aus den Eingaben das RawPortfolio, das sonst der comdirect-Abruf liefert. */
export function manualRaw(positions: ManualPosition[]): RawPortfolio {
  const raw: RawPortfolio = { positions: [], transactions: [] };
  for (const p of positions) {
    if (!(p.quantity > 0)) continue;
    const instrument: RawInstrument = { isin: p.isin, name: p.name, shortName: p.name, staticData: { instrumentType: TYPE_OF_KIND[p.kind] } };
    raw.positions.push({
      quantity: { value: String(p.quantity) },
      instrument,
      ...(p.buyValue !== null ? { purchaseValue: { value: String(p.buyValue) } } : {}),
    });
    // Mit Kaufdatum und Kaufsumme entsteht ein echter Kauf-Umsatz: Chart und Rendite
    // reichen dann bis zum Kaufdatum zurück. Ohne Datum ergänzt mapPortfolio selbst
    // einen Eröffnungskauf, die Kaufsumme zählt über purchaseValue als Einstand.
    if (p.buyDate && p.buyValue !== null) {
      const tx: RawTransaction = {
        bookingDate: p.buyDate,
        quantity: { value: String(p.quantity) },
        instrument,
        transactionValue: { value: String(p.buyValue) },
        transactionType: { key: 'BUY' },
      };
      raw.transactions.push(tx);
    }
  }
  return raw;
}

/** Liest die Eingaben aus einem gespeicherten Stand zurück (auch nach dem Wiederherstellen einer Sicherung). */
export function manualPositionsOf(raw: RawPortfolio): ManualPosition[] {
  const buys = new Map<string, RawTransaction>();
  for (const t of raw.transactions) {
    const isin = t.instrument?.isin;
    if (isin && !buys.has(isin)) buys.set(isin, t);
  }
  const positions: ManualPosition[] = [];
  for (const p of raw.positions) {
    const isin = p.instrument?.isin;
    const quantity = Number(p.quantity?.value);
    if (!isin || !(quantity > 0)) continue;
    const buyValue = p.purchaseValue?.value !== undefined ? Number(p.purchaseValue.value) : NaN;
    const buyDate = buys.get(isin)?.bookingDate ?? null;
    positions.push({
      isin,
      name: p.instrument?.name ?? isin,
      kind: KIND_OF_TYPE[p.instrument?.staticData?.instrumentType ?? ''] ?? 'Sonstige',
      quantity,
      buyValue: isFinite(buyValue) && buyValue > 0 ? buyValue : null,
      buyDate: isFinite(buyValue) && buyValue > 0 ? buyDate : null,
    });
  }
  return positions;
}

/** „1.234,56“, „1234,56“ oder „1.5“ → Zahl; null, wenn unlesbar oder nicht größer als 0. */
export function parseGermanNumber(text: string): number | null {
  const t = text.trim().replace(/[€\s]/g, '');
  if (!t) return null;
  let normalized: string;
  if (t.includes(',')) {
    // Deutsch: Punkte sind Tausenderzeichen, das Komma trennt die Dezimalstellen
    normalized = t.replace(/\./g, '').replace(',', '.');
  } else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(t)) {
    // Nur Punkte im Tausender-Muster („1.234“): als Tausenderzeichen lesen
    normalized = t.replace(/\./g, '');
  } else {
    normalized = t;
  }
  if (!/^\d+(\.\d+)?$/.test(normalized)) return null;
  const value = Number(normalized);
  return isFinite(value) && value > 0 ? value : null;
}

/** „24.12.2024“ oder „2024-12-24“ → ISO-Datum; null bei unlesbaren oder unmöglichen Daten. */
export function parseGermanDate(text: string): string | null {
  const t = text.trim();
  if (!t) return null;
  let year: number, month: number, day: number;
  const german = t.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  const iso = t.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (german) {
    day = Number(german[1]);
    month = Number(german[2]);
    year = Number(german[3]);
  } else if (iso) {
    year = Number(iso[1]);
    month = Number(iso[2]);
    day = Number(iso[3]);
  } else {
    return null;
  }
  // Über den Kalender prüfen: der 31.02. rutscht sonst still in den März
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Setzt beim Tippen die Punkte ins Datum: „24062021“ → „24.06.2021“ (auch Zwischenstände). */
export function maskGermanDate(text: string): string {
  const d = text.replace(/\D/g, '').slice(0, 8);
  if (d.length <= 2) return d;
  if (d.length <= 4) return `${d.slice(0, 2)}.${d.slice(2)}`;
  return `${d.slice(0, 2)}.${d.slice(2, 4)}.${d.slice(4)}`;
}

/** Setzt beim Tippen den Punkt in den Monat: „062021“ → „06.2021“. */
export function maskGermanMonth(text: string): string {
  const d = text.replace(/\D/g, '').slice(0, 6);
  if (d.length <= 2) return d;
  return `${d.slice(0, 2)}.${d.slice(2)}`;
}

/** „06.2021“ oder „6.2021“ → YYYY-MM; null bei Unlesbarem. */
export function parseGermanMonth(text: string): string | null {
  const m = text.trim().match(/^(\d{1,2})\.(\d{4})$/);
  if (!m) return null;
  const month = Number(m[1]);
  if (month < 1 || month > 12) return null;
  return `${m[2]}-${String(month).padStart(2, '0')}`;
}

export interface SavingsEstimate {
  /** Geschätzte Kaufsumme insgesamt */
  cost: number;
  /** Rechnerische Monatsrate */
  monthly: number;
  months: number;
  /** Erster Kauf (am Ausführungstag des Startmonats), als Kaufdatum übernehmbar */
  start: string;
}

/**
 * Schätzt die Kaufsumme eines Sparplans: Modellrechnung mit gleichbleibender Monatsrate.
 * Eine feste Rate kauft je Monat Rate/Kurs Anteile; die Rate, die bis heute genau auf die
 * angegebene Stückzahl führt, ergibt die Summe. Nicht exakt, aber besser als gar kein Einstand.
 *
 * @param day Ausführungstag im Monat (1–31); in kürzeren Monaten der letzte Tag.
 *   Ein, zwei Tage Unterschied fallen kaum ins Gewicht, ein fester 15. schon.
 */
export function estimateSavingsCost(points: PricePoint[], startMonth: string, asOf: string, quantity: number, day = 1): SavingsEstimate | null {
  if (!(quantity > 0) || !points.length || !/^\d{4}-\d{2}$/.test(startMonth)) return null;
  if (!(Number.isInteger(day) && day >= 1 && day <= 31)) return null;
  const dates: string[] = [];
  let year = Number(startMonth.slice(0, 4));
  let month = Number(startMonth.slice(5, 7));
  while (dates.length <= 1200) {
    // Tag 31 heißt in kürzeren Monaten „am Monatsletzten“ (Tag 0 des Folgemonats)
    const lastOfMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const date = `${year}-${String(month).padStart(2, '0')}-${String(Math.min(day, lastOfMonth)).padStart(2, '0')}`;
    if (date > asOf) break;
    dates.push(date);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  // Unter zwei Monaten ist es kein Sparplan; über 100 Jahren ein Tippfehler
  if (dates.length < 2 || dates.length > 1200) return null;
  // Kurse müssen den Zeitraum abdecken, sonst würde stillschweigend der älteste Kurs gelten
  if (points[0].date > dates[0]) return null;
  let sum = 0;
  for (const date of dates) {
    const price = pointAt(points, date);
    if (!price || !(price > 0)) return null;
    sum += 1 / price;
  }
  const monthly = quantity / sum;
  return { cost: monthly * dates.length, monthly, months: dates.length, start: dates[0] };
}

/** Prüfziffer nach ISO 6166: Buchstaben in Zahlen übersetzen, dann Luhn von rechts. */
function checksumOk(isin: string): boolean {
  const digits = [...isin.slice(0, 11)].map((c) => (c >= 'A' ? String(c.charCodeAt(0) - 55) : c)).join('');
  let sum = 0;
  let double = true;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = Number(digits[i]) * (double ? 2 : 1);
    if (d > 9) d -= 9;
    sum += d;
    double = !double;
  }
  return (10 - (sum % 10)) % 10 === Number(isin[11]);
}

/** Bereinigt eine eingetippte ISIN; null, wenn Aufbau oder Prüfziffer nicht stimmen (Tippfehler). */
export function normalizeIsin(text: string): string | null {
  const t = text.toUpperCase().replace(/[\s-]/g, '');
  if (!/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(t)) return null;
  return checksumOk(t) ? t : null;
}
