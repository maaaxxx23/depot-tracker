import { useEffect, useRef, useState } from 'react';
import { Alert, InputAccessoryView, Keyboard, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { localDate } from '../../comdirect/sync';
import { ManualPosition, normalizeIsin, parseGermanDate, parseGermanNumber } from '../../data/manual';
import { lookupIsin } from '../../market/yahoo';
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
  const [isin, setIsin] = useState('');
  const [name, setName] = useState('');
  const [stueck, setStueck] = useState('');
  const [summe, setSumme] = useState('');
  const [datum, setDatum] = useState('');
  /** ISIN der Position, die gerade geändert wird; null = neue Position */
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const nameRef = useRef<TextInputHandle>(null);
  const stueckRef = useRef<TextInputHandle>(null);

  const clearForm = () => {
    setIsin('');
    setName('');
    setStueck('');
    setSumme('');
    setDatum('');
    setEditing(null);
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

  const submit = async () => {
    tapFeedback();
    const cleanIsin = normalizeIsin(isin);
    if (!cleanIsin) {
      Alert.alert('ISIN prüfen', 'Eine ISIN hat 12 Zeichen, z. B. IE00B4L5Y983 – so steht sie in jeder Abrechnung und im Onlinebanking. Diese hier sieht nach einem Tippfehler aus.');
      return;
    }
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
  const field = (label: string, hint: string | null, node: React.ReactNode) => (
    <View style={{ gap: 6 }}>
      <Text style={[styles.label, { fontWeight: '600' }]}>{label}</Text>
      {node}
      {hint ? <Text style={styles.small}>{hint}</Text> : null}
    </View>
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
        'Steht in jeder Abrechnung und in deinem Onlinebanking, z. B. IE00B4L5Y983',
        <TextInput
          style={input}
          value={isin}
          onChangeText={setIsin}
          editable={!editing}
          autoCapitalize="characters"
          autoCorrect={false}
          placeholder="IE00…"
          placeholderTextColor={theme.muted}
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
        'TT.MM.JJJJ; nur zusammen mit der Kaufsumme – dann reichen Chart und Rendite bis dahin zurück. Bei mehreren Käufen nimm den ersten.',
        <TextInput style={input} value={datum} onChangeText={setDatum} keyboardType="numbers-and-punctuation" placeholder="24.06.2021" placeholderTextColor={theme.muted} inputAccessoryViewID={ACCESSORY_DONE} />,
      )}
      {field(
        'Name (optional)',
        'Leer lassen: Die App übernimmt den Namen von Yahoo',
        <TextInput ref={nameRef} style={input} value={name} onChangeText={setName} autoCorrect={false} placeholder="z. B. MSCI World" placeholderTextColor={theme.muted} returnKeyType="done" />,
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
