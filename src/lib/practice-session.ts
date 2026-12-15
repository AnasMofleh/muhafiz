/**
 * What a practice session trains. Every session is set up from scratch on the
 * practice screen and handed to a mode through its route params: either
 * nothing (continue the plan) or an ayah range, which is what a span of
 * surahs, a span of juz and a mushaf page all come down to.
 */

import { useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';

import { ayahRefOfGlobal, getIndex, getSurah, globalAyahNumber } from '@/data/quran';
import { ensureDb, getAllCards } from '@/lib/db';
import { loadPlanSession, type CardRow } from '@/lib/modes';
import { buildChunks, makeCardRow, mergeUnits } from '@/lib/scheduler';
import type { AppLanguage } from '@/store/settings';

/** Inclusive range of global ayah numbers (1..6236). */
export interface AyahRange {
  from: number;
  to: number;
}

/** A stretch of ayahs inside one surah. */
export interface AyahSpan {
  surah: number;
  startAyah: number;
  endAyah: number;
}

/** The range chosen for this session; null means "continue the plan". */
export function useSessionRange(): AyahRange | null {
  const params = useLocalSearchParams<{ from?: string; to?: string }>();
  const from = Number(params.from);
  const to = Number(params.to);
  return useMemo(() => {
    const valid =
      Number.isInteger(from) &&
      Number.isInteger(to) &&
      from >= 1 &&
      from <= to &&
      to <= getIndex().ayahCount;
    return valid ? { from, to } : null;
  }, [from, to]);
}

export function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** Split a range at surah boundaries, in mushaf order. */
export function rangeSpans({ from, to }: AyahRange): AyahSpan[] {
  const first = ayahRefOfGlobal(from);
  const last = ayahRefOfGlobal(to);
  const spans: AyahSpan[] = [];
  for (let surah = first.surah; surah <= last.surah; surah += 1) {
    spans.push({
      surah,
      startAyah: surah === first.surah ? first.ayah : 1,
      endAyah: surah === last.surah ? last.ayah : (getIndex().surahs[surah - 1]?.ayahCount ?? 1),
    });
  }
  return spans;
}

function surahName(surah: number, language: AppLanguage): string {
  const meta = getIndex().surahs[surah - 1];
  return (language === 'ar' ? meta?.name : meta?.englishName) ?? String(surah);
}

/** "Al-Baqara 6–12", or "Al-Mulk 1 – Al-Qalam 52" across surahs. */
export function rangeLabel({ from, to }: AyahRange, language: AppLanguage): string {
  const first = ayahRefOfGlobal(from);
  const last = ayahRefOfGlobal(to);
  const start = `${surahName(first.surah, language)} ${first.ayah}`;
  if (from === to) return start;
  return first.surah === last.surah
    ? `${start}–${last.ayah}`
    : `${start} – ${surahName(last.surah, language)} ${last.ayah}`;
}

export function spanLabel(span: AyahSpan, language: AppLanguage): string {
  return rangeLabel(
    {
      from: globalAyahNumber({ surah: span.surah, ayah: span.startAyah }),
      to: globalAyahNumber({ surah: span.surah, ayah: span.endAyah }),
    },
    language
  );
}

/** Cards to grade in this session (Flashcards and Quiz). */
export async function loadSessionCards(range: AyahRange | null): Promise<CardRow[]> {
  if (!range) {
    const { lesson, review } = await loadPlanSession();
    return [...lesson, ...review];
  }
  await ensureDb();
  const stored = new Map((await getAllCards()).map((card) => [card.unitKey, card]));
  const spans = rangeSpans(range);
  const surahs = await Promise.all(spans.map((span) => getSurah(span.surah)));
  // Unseen units stay in memory until they are graded, so browsing a range
  // never floods the plan's revision with cards nobody practiced.
  return spans.flatMap((span, i) => {
    const surah = surahs[i];
    if (!surah) return [];
    return buildChunks(surah, span.startAyah, span.endAyah).map(
      (chunk) =>
        stored.get(chunk.unitKey) ?? makeCardRow(span.surah, chunk.startAyah, chunk.endAyah)
    );
  });
}

export interface ReciteSession {
  /** Passages to recite, one surah at a time. */
  spans: AyahSpan[];
  /** Plan units behind those passages; empty for a chosen range. */
  units: CardRow[];
}

/** Passages for Hide & Recite: the plan's lesson first, then its revision. */
export async function loadReciteSession(range: AyahRange | null): Promise<ReciteSession> {
  if (range) return { spans: rangeSpans(range), units: [] };
  const { lesson, review } = await loadPlanSession();
  return {
    spans: [lesson, review].flatMap((cards) => mergeUnits(cards.map((card) => card.unitKey))),
    units: [...lesson, ...review],
  };
}
