/**
 * Local-first grading links: a student shares a grading REQUEST (which
 * ayahs to listen to), a sheikh/friend opens it, marks each ayah, and gets a
 * RESULT link to send back. The student opens it (or pastes the message) and
 * the grades land in their FSRS schedule. No server involved.
 *
 * Payloads are compact and URL-safe so they survive WhatsApp pasting:
 *   Request: GR:{surah}:{from}-{to}:{seed}
 *   Result:  GRR:{surah}:{from}-{to}:{rating},{rating},...:{seed} (one rating per ayah)
 */

import { getCardsForSurah, getOrCreateCard } from '@/lib/db';
import { EVALUATION_MODE, gradeCardReview, loadPlanSession, type CardRow } from '@/lib/modes';
import { unitKeyFor, type Rating } from '@/lib/scheduler';

export interface GradingRequest {
  surah: number;
  fromAyah: number;
  toAyah: number;
  /** Random seed identifying this request (kept short). */
  seed: string;
}

export interface GradingResult {
  surah: number;
  fromAyah: number;
  toAyah: number;
  /** ayah number -> FSRS rating. */
  ratings: Record<number, Rating>;
  /** Seed of the request it answers, so one evaluation is only saved once. */
  seed: string | null;
}

const REQUEST_RE = /GR:(\d{1,3}):(\d{1,3})-(\d{1,3}):([A-Z2-9]{6})/;
const RESULT_RE = /GRR:(\d{1,3}):(\d{1,3})-(\d{1,3}):([1-4](?:,[1-4])*)(?::([A-Z2-9]{6}))?/;

function clampAyah(surah: number, ayah: number): number {
  return Math.min(286, Math.max(1, ayah));
}

/** A fresh request for one surah's ayahs. */
export function newGradingRequest(surah: number, fromAyah: number, toAyah: number): GradingRequest {
  const seed = Math.random().toString(36).slice(2, 8).toUpperCase().replace(/[01]/g, 'X');
  return { surah, fromAyah, toAyah, seed: seed.padEnd(6, 'X') };
}

/**
 * Link that opens the request ready to grade. The payload stays readable in
 * the URL, so a pasted message can be parsed too.
 */
export function gradingRequestLink(req: GradingRequest, appUrl: string): string {
  return `${appUrl}grade?p=GR:${req.surah}:${req.fromAyah}-${req.toAyah}:${req.seed}`;
}

export function parseGradingRequest(text: string): GradingRequest | null {
  const match = REQUEST_RE.exec(text);
  if (!match) return null;
  const surah = Number(match[1]);
  const fromAyah = clampAyah(surah, Number(match[2]));
  const toAyah = Math.max(fromAyah, clampAyah(surah, Number(match[3])));
  return { surah, fromAyah, toAyah, seed: match[4] };
}

/** Link that shows the result on the student's Recite screen. */
export function gradingResultLink(
  req: GradingRequest,
  ratings: Record<number, Rating>,
  appUrl: string
): string {
  const list: number[] = [];
  for (let ayah = req.fromAyah; ayah <= req.toAyah; ayah += 1) list.push(ratings[ayah] ?? 3);
  const ayahs = `${req.fromAyah}-${req.toAyah}`;
  return `${appUrl}recite?result=GRR:${req.surah}:${ayahs}:${list.join(',')}:${req.seed}`;
}

export function parseGradingResult(text: string): GradingResult | null {
  const match = RESULT_RE.exec(text);
  if (!match) return null;
  const surah = Number(match[1]);
  const fromAyah = clampAyah(surah, Number(match[2]));
  const toAyah = Math.max(fromAyah, clampAyah(surah, Number(match[3])));
  const values = match[4].split(',').map(Number) as Rating[];
  const ratings: Record<number, Rating> = {};
  let ayah = fromAyah;
  for (const value of values) {
    if (ayah > toAyah) break;
    if (value === 1 || value === 2 || value === 3 || value === 4) {
      ratings[ayah] = value;
    }
    ayah += 1;
  }
  return { surah, fromAyah, toAyah, ratings, seed: match[5] ?? null };
}

/**
 * Save an evaluation to the student's plan. Like the voice check, it counts
 * once per unit: a unit gets the average of its ayahs, rounded down.
 */
export async function applyGradingResult(
  result: GradingResult
): Promise<{ count: number; xp: number }> {
  const { surah, fromAyah, toAyah, ratings } = result;
  const { lesson, review } = await loadPlanSession();
  // A unit the plan has not stored yet is only done when all of it was heard.
  const planned = [...lesson, ...review].filter(
    (card) => card.surah === surah && card.startAyah >= fromAyah && card.endAyah <= toAyah
  );
  const known = [...planned, ...(await getCardsForSurah(surah))];

  const units = new Map<string, { card: CardRow; ratings: Rating[] }>();
  let count = 0;
  for (let ayah = fromAyah; ayah <= toAyah; ayah += 1) {
    const rating = ratings[ayah];
    if (!rating) continue;
    const card =
      known.find((c) => c.startAyah <= ayah && c.endAyah >= ayah) ??
      (await getOrCreateCard(unitKeyFor(surah, ayah, ayah)));
    const unit = units.get(card.unitKey) ?? { card, ratings: [] };
    unit.ratings.push(rating);
    units.set(card.unitKey, unit);
    count += 1;
  }

  let xp = 0;
  for (const unit of units.values()) {
    const total = unit.ratings.reduce((sum, rating) => sum + rating, 0);
    const rating = Math.floor(total / unit.ratings.length) as Rating;
    xp += (await gradeCardReview({ card: unit.card, rating, mode: EVALUATION_MODE })).xp;
  }
  return { count, xp };
}
