import { getIndex, juzStartGlobal } from './quran';

/** Traditional names of the 30 ajzāʾ (by their opening words). */
export const JUZ_NAMES_AR: readonly string[] = [
  'الم',
  'سيقول',
  'تلك الرسل',
  'لن تنالوا',
  'والمحصنات',
  'لا يحب الله',
  'وإذا سمعوا',
  'ولو أننا',
  'قال الملأ',
  'واعلموا',
  'يعتذرون',
  'وما من دابة',
  'وما أبرئ',
  'ربما',
  'سبحان الذي',
  'قال ألم',
  'اقترب',
  'قد أفلح',
  'وقال الذين',
  'أمن خلق',
  'اتل ما أوحي',
  'ومن يقنت',
  'وما لي',
  'فمن أظلم',
  'إليه يرد',
  'حم',
  'قال فما خطبكم',
  'قد سمع الله',
  'تبارك الذي',
  'عم',
];

/** Inclusive global-ayah range [start, end] of a juz (1..30). */
export function juzRange(juz: number): [number, number] {
  const start = juzStartGlobal(juz);
  const end = juz < 30 ? juzStartGlobal(juz + 1) - 1 : getIndex().ayahCount;
  return [start, end];
}

/** Inclusive global-ayah range [start, end] of a surah (1..114). */
export function surahRange(surah: number): [number, number] {
  const index = getIndex();
  const start = (index.surahPrefix[surah - 1] ?? 0) + 1;
  const end = index.surahPrefix[surah] ?? index.ayahCount;
  return [start, end];
}

/** Juz (1..30) containing a global ayah number. */
export function juzOfGlobal(globalAyah: number): number {
  for (let juz = 30; juz >= 1; juz -= 1) {
    if (globalAyah >= juzStartGlobal(juz)) return juz;
  }
  return 1;
}
