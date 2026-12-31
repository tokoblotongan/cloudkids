import type { LessonItem } from '../types/game';

/** Palet pastel/cerah ramah anak untuk huruf A–Z. */
const LETTER_COLORS: string[] = [
  '#FF6B6B', '#FFA94D', '#FFD43B', '#69DB7C', '#38D9A9',
  '#4DABF7', '#748FFC', '#B197FC', '#F783AC', '#FF8E53',
  '#FFC078', '#8CE99A', '#66D9E8', '#91A7FF', '#DA77F2',
  '#F06595', '#FFA8A8', '#FFC9C9', '#A9E34B', '#63E6BE',
  '#74C0FC', '#A5D8FF', '#D0BFFF', '#FFDE5B', '#FFA94D', '#FFD8A8',
];

/** Palet angka 0–9. */
const NUMBER_COLORS: string[] = [
  '#4DABF7', '#FF6B6B', '#69DB7C', '#FFD43B', '#B197FC',
  '#FFA94D', '#38D9A9', '#F783AC', '#748FFC', '#8CE99A',
];

const LETTERS: string[] = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

const LETTER_SPEECH: string[] = LETTERS.map((c) => c);

const NUMBER_SPEECH: string[] = [
  'Nol', 'Satu', 'Dua', 'Tiga', 'Empat',
  'Lima', 'Enam', 'Tujuh', 'Delapan', 'Sembilan',
];

const letterItems: LessonItem[] = LETTERS.map((ch, i) => ({
  id: `huruf-${ch}`,
  label: ch,
  category: 'huruf',
  speechText: LETTER_SPEECH[i],
  color: LETTER_COLORS[i % LETTER_COLORS.length],
}));

const numberItems: LessonItem[] = NUMBER_SPEECH.map((speech, n) => ({
  id: `angka-${n}`,
  label: String(n),
  category: 'angka',
  speechText: speech,
  color: NUMBER_COLORS[n % NUMBER_COLORS.length],
}));

export const LESSONS: LessonItem[] = [...letterItems, ...numberItems];
