import { useEffectiveScheme } from './appearance';

const light = {
  background: '#F2F2F7',
  card: '#FFFFFF',
  text: '#111114',
  // Dunkel genug, dass sich Hinweistexte auch auf weißen Karten klar abheben (Tester-Feedback)
  muted: '#54545E',
  border: '#E3E3E8',
  // Warmes Gold als Akzent, an comdirect angelehnt; Schrift auf Gold nutzt onAccent
  accent: '#B98200',
  onAccent: '#1C1708',
  // Vergleichslinie in Blau: hebt sich klar vom goldenen Depot ab
  benchmark: '#2F6FEB',
  invested: '#9A9AA6',
  sale: '#8B5CF6',
  // Hilfebereich: eigenes warmes Goldgelb (bewusst nicht das comdirect-Gelb)
  help: '#B98200',
  helpSoft: 'rgba(217, 154, 0, 0.14)',
  positive: '#1A8F4E',
  negative: '#D1342F',
  chip: '#E6E6EC',
  warn: '#C77700',
  // Aufteilungsbalken, eine Farbe je Position; bewusst ohne die goldene Akzentfarbe,
  // damit sich markierte ETFs immer vom Design abheben
  palette: ['#2F6FEB', '#21A39A', '#8B5CF6', '#C75990', '#2B9FD8'],
};

const dark: typeof light = {
  background: '#000000',
  card: '#1C1C1F',
  text: '#F4F4F6',
  muted: '#9C9CA6',
  border: '#2E2E33',
  accent: '#F2C14E',
  onAccent: '#1C1708',
  benchmark: '#5B8DF6',
  invested: '#77777F',
  sale: '#A78BFA',
  help: '#F2C14E',
  helpSoft: 'rgba(242, 193, 78, 0.16)',
  positive: '#3CC37A',
  negative: '#FF6B61',
  chip: '#2C2C31',
  warn: '#F2A444',
  palette: ['#5B8DF6', '#35C2B6', '#A78BFA', '#EE86BC', '#62C5F0'],
};

export type Theme = typeof light;

export function useTheme(): Theme {
  return useEffectiveScheme() === 'dark' ? dark : light;
}
