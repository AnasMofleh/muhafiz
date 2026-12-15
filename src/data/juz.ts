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

/** Inclusive global-ayah range [start, end] of a mushaf page (1..604). */
export function pageRange(page: number): [number, number] {
  const { pageStarts, ayahCount } = getIndex();
  return [pageStarts[page - 1] ?? 1, (pageStarts[page] ?? ayahCount + 1) - 1];
}

/** Mushaf page (1..604) containing a global ayah number. */
export function pageOfGlobal(globalAyah: number): number {
  const { pageStarts } = getIndex();
  let page = pageStarts.length;
  while (page > 1 && (pageStarts[page - 1] ?? 0) > globalAyah) page -= 1;
  return page;
}

/** Juz (1..30) containing a global ayah number. */
export function juzOfGlobal(globalAyah: number): number {
  for (let juz = 30; juz >= 1; juz -= 1) {
    if (globalAyah >= juzStartGlobal(juz)) return juz;
  }
  return 1;
}

/** Surah (1..114) containing a global ayah number. */
export function surahOfGlobal(globalAyah: number): number {
  // surahPrefix[i] = ayahs before surah i + 1, so surah i + 1 starts at surahPrefix[i] + 1.
  const { surahPrefix } = getIndex();
  let surah = 114;
  while (surah > 1 && (surahPrefix[surah - 1] ?? 0) >= globalAyah) surah -= 1;
  return surah;
}

/** Arabic surah name without the leading "سُورَةُ" (e.g. "البَقَرَةِ"). */
export function surahShortNameAr(surah: number): string {
  const name = getIndex().surahs[surah - 1]?.name ?? '';
  return name.replace(/^سُورَةُ\s+/, '');
}
