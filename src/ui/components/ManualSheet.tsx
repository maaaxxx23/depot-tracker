import DateTimePicker from '@react-native-community/datetimepicker';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { Alert, InputAccessoryView, Keyboard, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { localDate } from '../../comdirect/sync';
import { estimateSavingsCost, ManualPosition, maskGermanDate, maskGermanMonth, normalizeIsin, parseGermanDate, parseGermanMonth, parseGermanNumber } from '../../data/manual';
import { fetchSeriesEur, lookupIsin } from '../../market/yahoo';
import { useEffectiveScheme } from '../appearance';
import { eur, quantity } from '../format';
import { PrivateText } from '../privacy';
import { Sheet } from '../Sheet';
import { tapFeedback } from '../haptics';
import { font, radius, useStyles } from '../styles';
import { SuccessToast } from './SuccessToast';

type TextInputHandle = React.ComponentRef<typeof TextInput>;

interface Props {
  visible: boolean;
  positions: ManualPosition[];
  onClose: () => void;
  /** Speichert die komplette Liste; eine leere Liste löscht das Hand-Depot wieder */
  onSave: (next: ManualPosition[]) => Promise<void>;
}

const ACCESSORY_DONE = 'manual-done';

const germanDay = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

/**
 * Depot von Hand erfassen (für alle ohne comdirect): je Position ISIN und Stückzahl,
 * auf Wunsch Kaufsumme und -datum. Die Kurse holt die App über die ISIN von Yahoo.
 */
export function ManualSheet({ visible, positions, onClose, onSave }: Props) {
  const { theme, styles } = useStyles();
  // Der iOS-Kalender folgt sonst dem System: In der App fest hell/dunkel gewählt, wäre er unlesbar
  const scheme = useEffectiveScheme();
  const [isin, setIsin] = useState('');
  const [name, setName] = useState('');
  const [stueck, setStueck] = useState('');
  const [summe, setSumme] = useState('');
  const [datum, setDatum] = useState('');
  /** ISIN der Position, die gerade geändert wird; null = neue Position */
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  // Kalender zum Kaufdatum bzw. zum Sparplan-Start (zusätzlich zur Eingabe von Hand)
  const [showCalendar, setShowCalendar] = useState(false);
  const [showSparCalendar, setShowSparCalendar] = useState(false);
  // Sparplan-Schätzung der Kaufsumme (Modellrechnung)
  const [showEstimator, setShowEstimator] = useState(false);
  const [sparSeit, setSparSeit] = useState('');
  /** Ausführungstag des Sparplans im Monat; leer = 1. */
  const [sparTag, setSparTag] = useState('');
  const [estimating, setEstimating] = useState(false);
  const [estimateInfo, setEstimateInfo] = useState<string | null>(null);
  const nameRef = useRef<TextInputHandle>(null);
  const stueckRef = useRef<TextInputHandle>(null);

  const clearForm = () => {
    setIsin('');
    setName('');
    setStueck('');
    setSumme('');
    setDatum('');
    setEditing(null);
    setShowCalendar(false);
    setShowSparCalendar(false);
    setShowEstimator(false);
    setSparSeit('');
    setSparTag('');
    setEstimateInfo(null);
  };

  useEffect(() => {
    if (visible) clearForm();
  }, [visible]);

  const startEditing = (p: ManualPosition) => {
    tapFeedback();
    setEditing(p.isin);
    setIsin(p.isin);
    setName(p.name);
    setStueck(quantity(p.quantity));
    setSumme(p.buyValue !== null ? p.buyValue.toLocaleString('de-DE', { maximumFractionDigits: 2 }) : '');
    setDatum(p.buyDate ? germanDay(p.buyDate) : '');
  };

  const save = async (next: ManualPosition[], message: string) => {
    setBusy(true);
    try {
      await onSave(next);
      clearForm();
      setToast(message);
    } catch (e) {
      Alert.alert('Speichern fehlgeschlagen', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  /** Gültige ISIN aus dem Eingabefeld; erklärt WKNs und Tippfehler. null = Eingabe passt nicht. */
  const requireIsin = (): string | null => {
    const clean = normalizeIsin(isin);
    if (clean) return clean;
    const t = isin.toUpperCase().replace(/[\s-]/g, '');
    if (/^[A-Z0-9]{6}$/.test(t)) {
      // Geprüft: Yahoos Suche kennt WKNs nicht – ohne ISIN gäbe es keine Kurse
      Alert.alert(
        'Das sieht nach einer WKN aus',
        'Yahoo findet Kurse leider nur über die ISIN (12 Zeichen). Sie steht direkt neben der WKN – in jeder Abrechnung, im Onlinebanking und auf der Anbieter-Seite des Fonds.',
      );
    } else {
      Alert.alert('ISIN prüfen', 'Eine ISIN hat 12 Zeichen, z. B. IE00B4L5Y983 – so steht sie in jeder Abrechnung und im Onlinebanking. Diese hier sieht nach einem Tippfehler aus.');
    }
    return null;
  };

  /**
   * Kaufsumme aus dem Sparplan schätzen: Die gleichbleibende Monatsrate, die beim echten
   * Kursverlauf bis heute genau auf die Stückzahl führt. Füllt Kaufsumme und Kaufdatum vor.
   */
  const estimate = async () => {
    tapFeedback();
    const cleanIsin = requireIsin();
    if (!cleanIsin) return;
    const qty = parseGermanNumber(stueck);
    if (qty === null) {
      Alert.alert('Stückzahl prüfen', 'Für die Schätzung braucht die App deine heutige Stückzahl.');
      return;
    }
    const month = parseGermanMonth(sparSeit);
    if (!month) {
      Alert.alert('Startmonat prüfen', 'Schreibe den Start als MM.JJJJ, z. B. 06.2021.');
      return;
    }
    const day = sparTag.trim() ? Number(sparTag) : 1;
    if (!(day >= 1 && day <= 31)) {
      Alert.alert('Kauftag prüfen', 'Der Tag im Monat liegt zwischen 1 und 31.');
      return;
    }
    setEstimating(true);
    try {
      const points = await fetchSeriesEur(fetch, cleanIsin);
      const est = points ? estimateSavingsCost(points, month, localDate(), qty, day) : null;
      if (!est) {
        Alert.alert(
          'Schätzen nicht möglich',
          'Dafür braucht es mindestens zwei Monate und Yahoo-Kurse für den ganzen Zeitraum. Prüfe ISIN und Startmonat – oder trage die Kaufsumme von Hand ein.',
        );
        return;
      }
      setSumme(est.cost.toLocaleString('de-DE', { maximumFractionDigits: 0 }));
      setDatum(germanDay(est.start));
      setEstimateInfo(
        `Rechnerisch: ≈ ${eur(est.monthly)} im Monat über ${est.months} Monate, zusammen ≈ ${eur(est.cost)}. Modellrechnung mit gleichbleibender Rate – kein Kontoauszug. Du kannst beide Felder noch anpassen.`,
      );
    } catch {
      Alert.alert('Gerade keine Verbindung', 'Die Schätzung braucht Kurse von Yahoo. Versuch es später noch einmal.');
    } finally {
      setEstimating(false);
    }
  };

  const submit = async () => {
    tapFeedback();
    const cleanIsin = requireIsin();
    if (!cleanIsin) return;
    const qty = parseGermanNumber(stueck);
    if (qty === null) {
      Alert.alert('Stückzahl prüfen', 'Gib an, wie viele Anteile du heute insgesamt hast – als Zahl größer 0, z. B. 12 oder 3,517.');
      return;
    }
    const value = summe.trim() ? parseGermanNumber(summe) : null;
    if (summe.trim() && value === null) {
      Alert.alert('Kaufsumme prüfen', 'Gib an, was der Bestand beim Kauf insgesamt gekostet hat, z. B. 2.500 oder 1.234,56.');
      return;
    }
    let date: string | null = null;
    if (datum.trim()) {
      date = parseGermanDate(datum);
      if (!date) {
        Alert.alert('Kaufdatum prüfen', 'Schreibe das Datum als TT.MM.JJJJ, z. B. 24.06.2021.');
        return;
      }
      if (date > localDate()) {
        Alert.alert('Kaufdatum prüfen', 'Das Kaufdatum liegt in der Zukunft.');
        return;
      }
      if (value === null) {
        Alert.alert('Kaufsumme fehlt', 'Mit Kaufdatum braucht die App auch die Kaufsumme, sonst kann sie den Kauf nicht einordnen. Trage sie nach – oder lass beides leer.');
        return;
      }
    }
    if (positions.some((p) => p.isin === cleanIsin && p.isin !== editing)) {
      Alert.alert('Schon erfasst', 'Zu dieser ISIN gibt es schon eine Position. Tippe sie in der Liste an, um sie zu ändern.');
      return;
    }

    // Bei Yahoo nachschlagen: bestätigt die ISIN und liefert Name und Art des Papiers
    setBusy(true);
    let found: { name: string; kind: ManualPosition['kind'] } | null = null;
    let offline = false;
    try {
      found = await lookupIsin(fetch, cleanIsin);
    } catch {
      offline = true;
    }
    setBusy(false);

    const position: ManualPosition = {
      isin: cleanIsin,
      name: name.trim() || found?.name || cleanIsin,
      kind: found?.kind ?? 'Sonstige',
      quantity: qty,
      buyValue: value,
      buyDate: date,
    };
    const next = editing ? positions.map((p) => (p.isin === editing ? position : p)) : [...positions, position];
    const message = editing ? 'Geändert' : `Erfasst · ${position.name}`;

    if (!found && !offline) {
      Alert.alert(
        'Bei Yahoo nicht gefunden',
        'Zu dieser ISIN findet Yahoo keine Kurse – ohne Kurse kann die App die Position nicht bewerten. Prüfe die ISIN noch einmal. Du kannst sie auch übernehmen; die Position erscheint dann erst, sobald es Kurse gibt.',
        [
          { text: 'Noch mal prüfen', style: 'cancel' },
          { text: 'Trotzdem übernehmen', onPress: () => save(next, message) },
        ],
      );
      return;
    }
    await save(next, message);
    if (offline) {
      Alert.alert('Gerade offline?', 'Die Position ist gespeichert. Name und Kurse holt die App von Yahoo, sobald wieder eine Verbindung besteht – zieh dann oben am ↻.');
    }
  };

  const remove = () => {
    if (!editing) return;
    const gone = positions.find((p) => p.isin === editing);
    Alert.alert('Position entfernen?', `${gone?.name ?? editing} wird aus deinem Depot in der App entfernt.`, [
      { text: 'Abbrechen', style: 'cancel' },
      { text: 'Entfernen', style: 'destructive', onPress: () => save(positions.filter((p) => p.isin !== editing), 'Entfernt') },
    ]);
  };

  const input = {
    backgroundColor: theme.card,
    color: theme.text,
    borderRadius: radius.button,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: font.button,
  } as const;
  const secondary = { backgroundColor: theme.chip, borderRadius: radius.control, paddingVertical: 11, alignItems: 'center' as const };
  const secondaryText = { color: theme.accent, fontSize: font.body, fontWeight: '600' as const };
  const field = (label: string, hint: string | null, node: React.ReactNode) => (
    <View style={{ gap: 6 }}>
      <Text style={[styles.label, { fontWeight: '600' }]}>{label}</Text>
      {node}
      {hint ? <Text style={styles.small}>{hint}</Text> : null}
    </View>
  );

  /**
   * Datumsfeld mit Kalender-Symbol im Feld statt als eigener Knopf daneben.
   * Der aufgeklappte Kalender bleibt beim Blättern offen, zugeklappt wird über das Symbol.
   */
  const dateField = (opts: {
    value: string;
    placeholder: string;
    onType: (v: string) => void;
    open: boolean;
    setOpen: (v: boolean) => void;
    pickerValue: Date;
    onPick: (picked: Date) => void;
    accessibility: string;
    /** Liegt das Feld auf einer Karte, hebt es sich über die Hintergrundfarbe ab */
    onCard?: boolean;
  }) => (
    <>
      <View style={[input, styles.row, { paddingHorizontal: 0, paddingVertical: 0 }, opts.onCard && { backgroundColor: theme.background }]}>
        <TextInput
          style={{ flex: 1, color: theme.text, fontSize: font.button, paddingHorizontal: 14, paddingVertical: 12 }}
          value={opts.value}
          onChangeText={opts.onType}
          keyboardType="number-pad"
          placeholder={opts.placeholder}
          placeholderTextColor={theme.muted}
          inputAccessoryViewID={ACCESSORY_DONE}
        />
        <Pressable
          onPress={() => {
            tapFeedback();
            Keyboard.dismiss();
            opts.setOpen(!opts.open);
          }}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityState={{ expanded: opts.open }}
          accessibilityLabel={opts.open ? 'Kalender schließen' : opts.accessibility}
          style={({ pressed }) => ({ paddingHorizontal: 13, paddingVertical: 11, opacity: pressed ? 0.6 : 1 })}
        >
          <Ionicons name={opts.open ? 'calendar' : 'calendar-outline'} size={20} color={opts.open ? theme.accent : theme.muted} />
        </Pressable>
      </View>
      {opts.open && (
        <View style={{ backgroundColor: opts.onCard ? theme.background : theme.card, borderRadius: radius.button, paddingHorizontal: 6 }}>
          <DateTimePicker
            value={opts.pickerValue}
            mode="date"
            display="inline"
            maximumDate={new Date()}
            accentColor={theme.accent}
            themeVariant={scheme}
            onChange={(_, picked) => {
              if (picked) opts.onPick(picked);
            }}
          />
        </View>
      )}
    </>
  );

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Depot von Hand erfassen"
      notice={toast ? <SuccessToast message={toast} topInset={2} onDone={() => setToast(null)} /> : undefined}
    >
      <Text style={[styles.text, { color: theme.muted }]}>
        Für alle ohne comdirect: Erfasse jede Position einmal – ISIN und Stückzahl reichen, die Kurse holt die App von
        Yahoo. Nach einem Kauf oder Verkauf änderst du einfach die Stückzahl.
      </Text>

      {positions.length > 0 && (
        <>
          <Text style={[styles.label, { fontWeight: '600', paddingHorizontal: 4 }]}>Deine Positionen</Text>
          <View style={[styles.card, { gap: 0, paddingVertical: 4 }]}>
            {positions.map((p, i) => (
              <Pressable
                key={p.isin}
                onPress={() => startEditing(p)}
                accessibilityRole="button"
                accessibilityLabel={`${p.name} ändern`}
                style={({ pressed }) => [
                  { paddingVertical: 10, gap: 2, opacity: pressed ? 0.6 : 1 },
                  i > 0 && { borderTopWidth: 0.5, borderTopColor: theme.muted },
                  editing === p.isin && { opacity: 0.5 },
                ]}
              >
                <Text style={[styles.label, { fontWeight: '600' }]} numberOfLines={1}>
                  {p.name}
                </Text>
                <Text style={styles.small}>
                  {p.isin} · {quantity(p.quantity)} Stück
                </Text>
                {p.buyValue !== null && (
                  <PrivateText style={styles.small}>{`Kauf: ${eur(p.buyValue)}${p.buyDate ? ` am ${germanDay(p.buyDate)}` : ''}`}</PrivateText>
                )}
              </Pressable>
            ))}
          </View>
        </>
      )}

      <Text style={[styles.label, { fontWeight: '600', paddingHorizontal: 4, marginTop: positions.length ? 8 : 0 }]}>
        {editing ? 'Position ändern' : 'Position hinzufügen'}
      </Text>
      {field(
        'ISIN',
        'Steht neben der WKN in jeder Abrechnung und im Onlinebanking, z. B. IE00B4L5Y983. Die WKN allein reicht nicht – die Kurssuche kennt nur ISINs.',
        <TextInput
          style={input}
          value={isin}
          onChangeText={setIsin}
          editable={!editing}
          autoCapitalize="characters"
          autoCorrect={false}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => stueckRef.current?.focus()}
        />,
      )}
      {field(
        'Stückzahl',
        'Wie viele Anteile du heute insgesamt hast; Nachkommastellen mit Komma',
        <TextInput ref={stueckRef} style={input} value={stueck} onChangeText={setStueck} keyboardType="decimal-pad" inputAccessoryViewID={ACCESSORY_DONE} />,
      )}
      {field(
        'Kaufsumme in Euro (optional)',
        'Was der Bestand beim Kauf insgesamt gekostet hat – dann zeigt die App „seit Kauf“',
        <TextInput style={input} value={summe} onChangeText={setSumme} keyboardType="decimal-pad" inputAccessoryViewID={ACCESSORY_DONE} />,
      )}
      {field(
        'Kaufdatum (optional)',
        'Einfach Ziffern tippen – die Punkte setzt die App – oder über den Kalender wählen. Nur zusammen mit der Kaufsumme; dann reichen Chart und Rendite bis dahin zurück. Bei mehreren Käufen nimm den ersten.',
        dateField({
          value: datum,
          placeholder: 'TT.MM.JJJJ',
          onType: (v) => setDatum(maskGermanDate(v)),
          open: showCalendar,
          setOpen: setShowCalendar,
          pickerValue: (() => {
            const iso = parseGermanDate(datum);
            return iso && iso <= localDate() ? new Date(`${iso}T12:00:00`) : new Date();
          })(),
          onPick: (picked) => setDatum(germanDay(localDate(picked))),
          accessibility: 'Kaufdatum im Kalender wählen',
        }),
      )}

      {/* Sparplan-Schätzung: füllt Kaufsumme und Kaufdatum rechnerisch vor */}
      <View style={[styles.card, { gap: 8 }]}>
        <Pressable
          onPress={() => {
            tapFeedback();
            setShowEstimator(!showEstimator);
          }}
          accessibilityRole="button"
          accessibilityState={{ expanded: showEstimator }}
          style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
        >
          <View style={[styles.row, { gap: 10 }]}>
            {/* flex: 1 statt space-between: So bleibt der Pfeil auch bei zweizeiligem Titel mittig daneben */}
            <Text style={[styles.label, { fontWeight: '600', flex: 1 }]}>Kaufsumme unbekannt? Aus dem Sparplan schätzen</Text>
            <Ionicons name={showEstimator ? 'chevron-up' : 'chevron-down'} size={18} color={theme.muted} />
          </View>
        </Pressable>
        {showEstimator && (
          <>
            <Text style={styles.small}>
              Wenn du ungefähr gleichmäßig per Sparplan einzahlst: Gib an, seit wann. Die App rechnet aus dem Kursverlauf
              zurück, welche gleichbleibende Monatsrate bis heute genau auf deine Stückzahl führt – eine Näherung, aber
              besser als gar kein Einstand. ISIN und Stückzahl müssen dafür oben stehen.
            </Text>
            <Text style={[styles.label, { fontWeight: '600' }]}>Sparplan seit</Text>
            {dateField({
              value: sparSeit,
              placeholder: 'MM.JJJJ',
              onType: (v) => setSparSeit(maskGermanMonth(v)),
              open: showSparCalendar,
              setOpen: setShowSparCalendar,
              pickerValue: (() => {
                const month = parseGermanMonth(sparSeit);
                return month && `${month}-15` <= localDate() ? new Date(`${month}-15T12:00:00`) : new Date();
              })(),
              // Nur der Monat zählt: Welcher Tag im Kalender angetippt wird, ist egal
              onPick: (picked) => {
                const iso = localDate(picked);
                setSparSeit(`${iso.slice(5, 7)}.${iso.slice(0, 4)}`);
              },
              accessibility: 'Startmonat im Kalender wählen',
              onCard: true,
            })}
            <View style={[styles.row, { justifyContent: 'space-between', gap: 12 }]}>
              <View style={{ flexShrink: 1, gap: 2 }}>
                <Text style={[styles.label, { fontWeight: '600' }]}>Kauftag im Monat</Text>
                <Text style={styles.small}>Wann dein Sparplan ausführt; ein, zwei Tage daneben machen kaum etwas aus</Text>
              </View>
              <TextInput
                style={[input, { backgroundColor: theme.background, width: 72, textAlign: 'center' }]}
                value={sparTag}
                onChangeText={(v) => setSparTag(v.replace(/\D/g, '').slice(0, 2))}
                keyboardType="number-pad"
                placeholder="1."
                placeholderTextColor={theme.muted}
                inputAccessoryViewID={ACCESSORY_DONE}
                accessibilityLabel="Ausführungstag des Sparplans im Monat"
              />
            </View>
            <Pressable
              disabled={estimating || !isin.trim() || !stueck.trim() || !sparSeit.trim()}
              onPress={estimate}
              style={({ pressed }) => [secondary, { opacity: estimating || !isin.trim() || !stueck.trim() || !sparSeit.trim() ? 0.4 : pressed ? 0.6 : 1 }]}
            >
              <Text style={secondaryText}>{estimating ? 'Hole Kurse von Yahoo …' : 'Kaufsumme schätzen'}</Text>
            </Pressable>
          </>
        )}
        {estimateInfo && <Text style={[styles.small, { color: theme.accent }]}>{estimateInfo}</Text>}
      </View>
      {field(
        'Name (optional)',
        'Leer lassen: Die App übernimmt den Namen von Yahoo',
        <TextInput ref={nameRef} style={input} value={name} onChangeText={setName} autoCorrect={false} returnKeyType="done" />,
      )}

      {Platform.OS === 'ios' && (
        <InputAccessoryView nativeID={ACCESSORY_DONE}>
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', backgroundColor: theme.card, borderTopWidth: 0.5, borderTopColor: theme.muted }}>
            <Pressable onPress={() => Keyboard.dismiss()} hitSlop={8} style={{ paddingHorizontal: 16, paddingVertical: 10 }}>
              <Text style={{ color: theme.accent, fontSize: font.button, fontWeight: '600' }}>Fertig</Text>
            </Pressable>
          </View>
        </InputAccessoryView>
      )}

      <Pressable
        disabled={busy || !isin.trim() || !stueck.trim()}
        onPress={submit}
        style={({ pressed }) => ({
          backgroundColor: theme.accent,
          borderRadius: radius.button,
          paddingVertical: 14,
          alignItems: 'center',
          opacity: busy || !isin.trim() || !stueck.trim() ? 0.4 : pressed ? 0.7 : 1,
        })}
      >
        <Text style={{ color: theme.onAccent, fontSize: font.button, fontWeight: '600' }}>
          {busy ? 'Bei Yahoo nachschlagen …' : editing ? 'Änderung übernehmen' : 'Hinzufügen'}
        </Text>
      </Pressable>
      {editing && (
        <View style={[styles.row, { justifyContent: 'space-between' }]}>
          <Pressable onPress={clearForm} hitSlop={6} style={({ pressed }) => ({ paddingVertical: 10, opacity: pressed ? 0.6 : 1 })}>
            <Text style={[styles.label, { color: theme.accent, fontWeight: '600' }]}>Neue Position stattdessen</Text>
          </Pressable>
          <Pressable onPress={remove} disabled={busy} hitSlop={6} style={({ pressed }) => ({ paddingVertical: 10, opacity: busy ? 0.4 : pressed ? 0.6 : 1 })}>
            <Text style={[styles.label, { color: theme.negative, fontWeight: '600' }]}>Entfernen</Text>
          </Pressable>
        </View>
      )}

      <Text style={styles.small}>
        Die Kaufsumme ist der Einstand inklusive Gebühren. Ohne sie fehlt „seit Kauf“; ohne Kaufdatum beginnen Chart und
        Rendite erst heute. Beides lässt sich jederzeit nachtragen.
      </Text>
    </Sheet>
  );
}
