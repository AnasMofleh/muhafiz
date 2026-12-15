/**
 * Shared helpers for the gamified practice modes.
 *
 * The screens stay presentational; queue building, grading/XP bookkeeping and
 * session copy all live here so Flashcards, Hide & Recite, Scratch and Quiz
 * grade a review exactly the same way.
 */

import { getIndex } from '@/data/quran';
import type { Ayah, AyahRef, SurahData } from '@/data/types';
import * as db from '@/lib/db';
import {
  localDateKey,
  type CardRow,
  type PlanRow,
} from '@/lib/db';
import {
  generatePlanDay,
  gradeToRating,
  makeCardRow,
  parseUnitKey,
  scheduleCard,
  type Rating,
} from '@/lib/scheduler';
import { xpForRating } from '@/lib/xp';

export type { CardRow, PlanDayRow, PlanRow } from '@/lib/db';
export type { Rating } from '@/lib/scheduler';

export const GRADE_LABELS: Record<Rating, string> = {
  1: 'Again',
  2: 'Hard',
  3: 'Good',
  4: 'Easy',
};

// ---------------------------------------------------------------------------
// Small pure helpers
// ---------------------------------------------------------------------------

/** Human line shown on a completed session card. */
export function sessionSummary(cardsDone: number): string {
  if (cardsDone <= 0) return 'No cards reviewed yet.';
  const noun = cardsDone === 1 ? 'card' : 'cards';
  return `${cardsDone} ${noun} reviewed`;
}

/** Error-rate -> FSRS grade mapping (re-exported for screens and tests). */
export function gradeErrorMapping(errorRate: number): Rating {
  return gradeToRating(errorRate);
}

/** The ayah after `ref`, crossing surah boundaries; null at 114:6. */
export function nextAyahRef(ref: AyahRef): AyahRef | null {
  const index = getIndex();
  const surah = index.surahs[ref.surah - 1];
  if (!surah) return null;
  if (ref.ayah < surah.ayahCount) return { surah: ref.surah, ayah: ref.ayah + 1 };
  if (ref.surah < 114) return { surah: ref.surah + 1, ayah: 1 };
  return null;
}

/** First `count` words of an Uthmani line (used on the flashcard front). */
export function firstWords(text: string, count: number): string {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, Math.max(0, count))
    .join(' ');
}

/** All loaded ayahs that belong to a chunk card, clamped to the surah. */
export function cardAyahs(surah: SurahData, card: CardRow): Ayah[] {
  const from = Math.max(1, card.startAyah);
  const to = Math.min(surah.ayahCount, card.endAyah);
  if (from > to) return [];
  return surah.ayahs.slice(from - 1, to);
}

/** Full Uthmani text of a chunk card. */
export function fullCardText(surah: SurahData, card: CardRow): string {
  return cardAyahs(surah, card)
    .map((ayah) => ayah.text_uthmani)
    .join(' ');
}

/** Alternate two lists so SABQI and MANZIL revision are interleaved. */
export function interleave<T>(first: T[], second: T[]): T[] {
  const result: T[] = [];
  const max = Math.max(first.length, second.length);
  for (let i = 0; i < max; i += 1) {
    if (i < first.length) result.push(first[i]);
    if (i < second.length) result.push(second[i]);
  }
  return result;
}

// ---------------------------------------------------------------------------
// Queue building
// ---------------------------------------------------------------------------

/**
 * Default queue for a free practice session: cards due now, then the most
 * recently reviewed cards (so a beginner always has something to practice).
 */
export async function loadDefaultQueue(limit = 10): Promise<CardRow[]> {
  await db.ensureDb();
  const due = await db.getDueCards(Date.now());
  if (due.length > 0) return due.slice(0, limit);

  // Nothing due: replay the cards from the latest review logs.
  const logs = await db.getReviewLogsSince(0);
  const seen: string[] = [];
  for (const log of [...logs].sort((a, b) => b.at - a.at)) {
    if (!seen.includes(log.cardKey)) seen.push(log.cardKey);
    if (seen.length >= limit) break;
  }

  const recent: CardRow[] = [];
  for (const key of seen) {
    const card = await db.getCard(key);
    if (card) recent.push(card);
  }
  if (recent.length > 0) return recent;

  // Last resort for a brand-new database with a plan but no reviews yet.
  const all = await db.getAllCards();
  return all
    .sort((a, b) => (b.lastReview ?? b.createdAt) - (a.lastReview ?? a.createdAt))
    .slice(0, limit);
}

export interface PlanSession {
  plan: PlanRow | null;
  /** New-lesson units that have not been practiced yet. */
  lesson: CardRow[];
  /** Revision units still open today, SABQI and MANZIL interleaved. */
  review: CardRow[];
  /** True when today's work is done and comes back as a repeat. */
  repeat: boolean;
}

/**
 * Where the plan currently stands: the part of today's plan day that has not
 * been practiced yet, lesson first. Once everything is done the whole day
 * comes back, so there is always something to train.
 *
 * Read-only for cards: looking at a session must not mark its lesson as
 * started, because the plan engine moves past every unit that has a card.
 * Units are stored when they are graded or recited (markCardPracticed).
 */
export async function loadPlanSession(limit = 20): Promise<PlanSession> {
  await db.ensureDb();
  const plan = await db.getActivePlan();
  if (!plan) return { plan: null, lesson: [], review: [], repeat: false };

  const day = await generatePlanDay(plan, localDateKey());
  const reviewKeys = [...new Set(interleave(day.sabqi, day.manzil))].filter(
    (key) => !day.sabaq.includes(key)
  );
  const dayKeys = [...day.sabaq, ...reviewKeys];
  const stored = new Map((await db.getCardsByKeys(dayKeys)).map((card) => [card.unitKey, card]));
  const rowsFor = (keys: string[], kindOf: (key: string) => string): CardRow[] =>
    keys.flatMap((key) => {
      const card = stored.get(key);
      if (card) return [card];
      const unit = parseUnitKey(key);
      return unit
        ? [makeCardRow(unit.surah, unit.startAyah, unit.endAyah, plan.id, kindOf(key))]
        : [];
    });

  const lesson = rowsFor(day.sabaq, () => 'sabaq');
  const otherDue = (await db.getDueCards(Date.now())).filter(
    (card) => !dayKeys.includes(card.unitKey)
  );
  const review = [
    ...rowsFor(reviewKeys, (key) => (day.sabqi.includes(key) ? 'sabqi' : 'manzil')),
    ...otherDue,
  ];

  const midnight = new Date().setHours(0, 0, 0, 0);
  const openLesson = lesson.filter((card) => card.lastReview === null);
  const openReview = review.filter((card) => (card.lastReview ?? 0) < midnight);

  if (openLesson.length + openReview.length > 0) {
    return {
      plan,
      lesson: openLesson,
      review: openReview.slice(0, limit - openLesson.length),
      repeat: false,
    };
  }
  if (lesson.length + review.length > 0) {
    return { plan, lesson, review: review.slice(0, limit - lesson.length), repeat: true };
  }
  // The goal is complete and nothing is due: replay the latest reviews.
  return { plan, lesson: [], review: await loadDefaultQueue(limit), repeat: true };
}

/**
 * Record that a unit was recited without grading it. The plan moves past it;
 * its FSRS schedule stays untouched, so it still comes back for revision.
 */
export async function markCardPracticed(card: CardRow, at = Date.now()): Promise<void> {
  const stored = await db.getCard(card.unitKey);
  await db.upsertCard({ ...(stored ?? card), lastReview: at });
}

// ---------------------------------------------------------------------------
// Grading pipeline
// ---------------------------------------------------------------------------

/**
 * Review modes for reciting by voice: checked by the app, or evaluated by
 * another person. Only these earn XP: self-graded and quiz reviews schedule
 * cards and keep the streak, nothing more.
 */
export const VOICE_MODE = 'recite-voice';
export const EVALUATION_MODE = 'recite-shared';

export interface GradeResult {
  xp: number;
  card: CardRow;
}

/**
 * Grade one card: schedule it with FSRS, persist the card, append the review
 * log and award XP (voice modes only). `db.addReviewLog` also mirrors XP into the ledger and
 * registers the daily streak activity, so we do not call those twice.
 */
export async function gradeCardReview(input: {
  card: CardRow;
  rating: Rating;
  mode: string;
  errorCount?: number;
  at?: number;
}): Promise<GradeResult> {
  const at = input.at ?? Date.now();
  const errorCount = Math.max(0, Math.round(input.errorCount ?? 0));
  const earnsXp = input.mode === VOICE_MODE || input.mode === EVALUATION_MODE;
  const xp = earnsXp ? xpForRating(input.rating, errorCount) : 0;
  const scheduled = await scheduleCard(input.card, input.rating, at);

  await db.upsertCard(scheduled);
  await db.addReviewLog({
    cardKey: scheduled.unitKey,
    rating: input.rating,
    mode: input.mode,
    errorCount,
    xp,
    at,
  });

  return { xp, card: scheduled };
}

/** Card status counts expressed in ayahs (used by badges). */
export async function getProgressSummary(): Promise<{
  mastered: number;
  learning: number;
  reviewing: number;
}> {
  const cards = await db.getAllCards();
  let mastered = 0;
  let learning = 0;
  let reviewing = 0;

  for (const card of cards) {
    const ayahs = Math.max(1, card.endAyah - card.startAyah + 1);
    if (card.status === 'mastered') mastered += ayahs;
    else if (card.status === 'reviewing') reviewing += ayahs;
    else learning += ayahs;
  }

  return { mastered, learning, reviewing };
}
