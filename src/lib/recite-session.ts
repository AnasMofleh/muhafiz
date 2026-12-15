/**
 * What the Recite screen shows and saves: mushaf pages split into words, the
 * plan's next passage, and the result of a reading.
 */

import { pageRange } from '@/data/juz';
import { ayahRefOfGlobal, getIndex, getSurah, globalAyahNumber } from '@/data/quran';
import { alignWords } from '@/lib/align';
import { getCardsForSurah } from '@/lib/db';
import type { LivePassage } from '@/lib/live-engine';
import { gradeCardReview, loadPlanSession, VOICE_MODE, type CardRow } from '@/lib/modes';
import { normalizeArabic, normalizeWord } from '@/lib/normalize-arabic';
import { rangeSpans, type AyahRange, type AyahSpan } from '@/lib/practice-session';
import {
  ayahOfKey,
  splitAyahWords,
  type Reading,
  type ReciteWord,
  type WordMark,
} from '@/lib/recite-tracker';
import { gradeToRating, mergeUnits } from '@/lib/scheduler';

export interface PageAyah {
  surah: number;
  number: number;
  words: ReciteWord[];
  /** Simplified spelling, for matching a transcript. */
  simple: string;
  /** This surah opens with a basmala line above its first ayah. */
  basmala: boolean;
}

export interface MushafPage {
  page: number;
  juz: number;
  ayahs: PageAyah[];
}

export async function loadMushafPage(page: number): Promise<MushafPage> {
  const [from, to] = pageRange(page);
  const spans = rangeSpans({ from, to });
  const surahs = await Promise.all(spans.map((span) => getSurah(span.surah)));
  const ayahs = spans.flatMap((span, i) =>
    (surahs[i]?.ayahs.slice(span.startAyah - 1, span.endAyah) ?? []).map((ayah) => ({
      surah: span.surah,
      number: ayah.number,
      words: splitAyahWords(span.surah, ayah.number, ayah.text_uthmani),
      simple: ayah.text_simple,
      basmala: ayah.basmalaStripped,
      juz: ayah.juz,
    }))
  );
  return { page, juz: ayahs[0]?.juz ?? 1, ayahs };
}

export interface PlanPassage extends AyahRange {
  /** A new lesson, or revision once today's lesson is done. */
  kind: 'lesson' | 'review';
  /** Today's work is done; this is offered again. */
  repeat: boolean;
}

function spanRange(span: AyahSpan): AyahRange {
  return {
    from: globalAyahNumber({ surah: span.surah, ayah: span.startAyah }),
    to: globalAyahNumber({ surah: span.surah, ayah: span.endAyah }),
  };
}

/** The passage the plan wants recited next; null without a plan. */
export async function loadPlanPassage(): Promise<PlanPassage | null> {
  const { plan, lesson, review, repeat } = await loadPlanSession();
  const cards = lesson.length > 0 ? lesson : review;
  if (!plan || cards.length === 0) return null;
  const [first, ...rest] = mergeUnits(cards.map((card) => card.unitKey)).map(spanRange);
  const passage = { ...first };
  // A lesson can run on into the next surah.
  for (const next of rest) {
    if (next.from !== passage.to + 1) break;
    passage.to = next.to;
  }
  return { ...passage, kind: lesson.length > 0 ? 'lesson' : 'review', repeat };
}

/**
 * What to tell the engine: start exactly where the reader starts, so similar
 * ayahs nearby are not mistaken for it, and let them read on past the end.
 * Null (find the place yourself) when the passage spans several surahs.
 */
export function passageFor(range: AyahRange): LivePassage | null {
  const first = ayahRefOfGlobal(range.from);
  const last = ayahRefOfGlobal(range.to);
  if (first.surah !== last.surah) return null;
  const toAyah = getIndex().surahs[first.surah - 1]?.ayahCount ?? last.ayah;
  return { surah: first.surah, fromAyah: first.ayah, toAyah };
}

/** Words of the given pages that fall inside a range, in mushaf order. */
export function wordsInRange(words: readonly ReciteWord[], range: AyahRange): ReciteWord[] {
  return words.filter((word) => {
    const global = globalAyahNumber(word);
    return global >= range.from && global <= range.to;
  });
}

// ---------------------------------------------------------------------------
// Checking a transcript (Groq)
// ---------------------------------------------------------------------------

interface TargetToken {
  text: string;
  word: ReciteWord;
}

/**
 * The simplified spelling can split words the Uthmani text joins ("يا أيها"),
 * so match tokens to displayed words by how far into the ayah they are.
 */
function ayahTokens(ayah: PageAyah): TargetToken[] {
  const tokens = ayah.simple.split(/\s+/).map(normalizeWord).filter(Boolean);
  if (tokens.length === ayah.words.length) {
    return tokens.map((text, i) => ({ text, word: ayah.words[i] }));
  }
  const ends: number[] = [];
  let length = 0;
  for (const word of ayah.words) ends.push((length += normalizeWord(word.text).length));
  const total = tokens.join('').length;
  let at = 0;
  return tokens.map((text) => {
    const middle = ((at + text.length / 2) / total) * length;
    at += text.length;
    const index = ends.findIndex((end) => middle <= end);
    return { text, word: ayah.words[index < 0 ? ayah.words.length - 1 : index] };
  });
}

/** The reading behind a transcript of the whole take. */
export function readingOfTranscript(ayahs: readonly PageAyah[], transcript: string): Reading {
  const read = new Set<number>();
  const marks = new Map<number, WordMark>();
  const tokens = ayahs.flatMap(ayahTokens);
  const heard = normalizeArabic(transcript).split(' ').filter(Boolean);
  const { words } = alignWords(
    tokens.map((token) => token.text),
    heard
  );

  const isHeard = (verdict: string) => verdict === 'correct' || verdict === 'uncertain';
  const first = words.findIndex((word) => isHeard(word.verdict));
  if (first < 0) return { read, marks };
  let last = first;
  words.forEach((word, i) => {
    if (isHeard(word.verdict)) last = i;
  });

  // Words before the first and after the last match were not recited.
  let at = 0;
  let previous: ReciteWord | null = null;
  words.forEach((aligned, i) => {
    if (aligned.verdict === 'extra') {
      if (i > first && i < last && previous && !marks.has(previous.key)) {
        marks.set(previous.key, { kind: 'added', confirmed: true });
      }
      return;
    }
    const word = tokens[at]?.word;
    at += 1;
    if (!word || i < first || i > last) return;
    previous = word;
    read.add(word.key);
    if (aligned.verdict === 'wrong') marks.set(word.key, { kind: 'wrong', confirmed: true });
    if (aligned.verdict === 'missing') marks.set(word.key, { kind: 'missed', confirmed: true });
  });
  return { read, marks };
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

/** Ayahs recited, as one span per surah. */
export function spansRead(reading: Reading): AyahSpan[] {
  const spans = new Map<number, AyahSpan>();
  for (const key of reading.read) {
    const { surah, ayah } = ayahOfKey(key);
    const span = spans.get(surah);
    if (!span) spans.set(surah, { surah, startAyah: ayah, endAyah: ayah });
    else {
      span.startAyah = Math.min(span.startAyah, ayah);
      span.endAyah = Math.max(span.endAyah, ayah);
    }
  }
  return [...spans.values()].sort((a, b) => a.surah - b.surah);
}

/** Share of a unit that must be recited before it counts as practiced. */
const UNIT_COVERAGE = 0.9;

/**
 * Save a reading to the plan: every unit recited to its end is graded by its
 * share of mistakes. Units only touched in passing stay as they were.
 */
export async function saveReading(
  reading: Reading,
  words: readonly ReciteWord[]
): Promise<{ units: number; xp: number }> {
  const surahs = spansRead(reading).map((span) => span.surah);
  if (surahs.length === 0) return { units: 0, xp: 0 };
  const { lesson, review } = await loadPlanSession();
  const stored = (await Promise.all(surahs.map((surah) => getCardsForSurah(surah)))).flat();

  const graded: CardRow[] = [];
  let xp = 0;
  for (const card of [...lesson, ...review, ...stored]) {
    const overlaps = graded.some(
      (other) =>
        other.surah === card.surah &&
        other.startAyah <= card.endAyah &&
        other.endAyah >= card.startAyah
    );
    if (overlaps) continue;
    const unit = words.filter(
      (word) =>
        word.surah === card.surah && word.ayah >= card.startAyah && word.ayah <= card.endAyah
    );
    const ayahCount = new Set(unit.map((word) => word.ayah)).size;
    if (ayahCount !== card.endAyah - card.startAyah + 1) continue;
    const recited = unit.filter((word) => reading.read.has(word.key)).length;
    if (!reading.read.has(unit[unit.length - 1].key) || recited < unit.length * UNIT_COVERAGE) {
      continue;
    }
    const errorCount = unit.filter((word) => reading.marks.get(word.key)?.confirmed).length;
    const rating = gradeToRating(errorCount / unit.length);
    xp += (await gradeCardReview({ card, rating, mode: VOICE_MODE, errorCount })).xp;
    graded.push(card);
  }
  return { units: graded.length, xp };
}
