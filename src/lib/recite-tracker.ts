/**
 * Turns what the recitation engine hears into what the reader sees: which
 * words were recited, where the marker is, which words had a mistake, and how
 * much of the reading was correct.
 *
 * Pure functions only, so the scoring can be tested without a microphone.
 */

import type { LiveEvent, LiveMistakeKind, WordRef } from './live-engine-types';

/** One displayed word of the mushaf, with any pause marks attached. */
export interface ReciteWord {
  key: number;
  surah: number;
  ayah: number;
  text: string;
}

export interface TrackedMistake {
  kind: LiveMistakeKind;
  state: 'suspected' | 'confirmed';
  key: number;
}

export interface TrackState {
  /** Words the reader was heard at, in order. */
  trail: readonly number[];
  /** Best guess while the engine is still finding the place. */
  guess: number | null;
  mistakes: ReadonlyMap<string, TrackedMistake>;
}

export interface WordMark {
  kind: LiveMistakeKind;
  confirmed: boolean;
}

export interface Reading {
  /** Every recited word, including passed-over and skipped ones. */
  read: ReadonlySet<number>;
  marks: ReadonlyMap<number, WordMark>;
}

export interface ReciteSummary {
  /** Share of the recited words that were correct, 0-100. */
  percent: number;
  wordsRead: number;
  wrong: number;
  /** Words left out, alone or as part of a skipped passage. */
  missed: number;
  added: number;
}

export const EMPTY_TRACK: TrackState = { trail: [], guess: null, mistakes: new Map() };

/** Sortable number for a word: mushaf order is numeric order. */
export function wordKey({ surah, ayah, word }: WordRef): number {
  return surah * 1_000_000 + ayah * 1_000 + word;
}

export function ayahOfKey(key: number): { surah: number; ayah: number } {
  return { surah: Math.floor(key / 1_000_000), ayah: Math.floor((key % 1_000_000) / 1_000) };
}

/** Pause marks and the rub-el-hizb sign stand alone in the text but are not words. */
const HAS_LETTER = /[\u0621-\u063A\u0641-\u064A\u0671-\u06D3]/;

/**
 * The only three ayahs where our text joins two words ("بَعْدَمَا") that the
 * engine counts separately.
 */
const JOINED_WORDS: Record<string, number> = { '2:181': 3, '8:6': 5, '13:37': 10 };

/** Splits an ayah into the words the engine counts. */
export function splitAyahWords(surah: number, ayah: number, text: string): ReciteWord[] {
  const joinedAt = JOINED_WORDS[`${surah}:${ayah}`];
  const words: ReciteWord[] = [];
  let leading = '';
  let number = 0;
  for (const token of text.split(/\s+/).filter(Boolean)) {
    if (HAS_LETTER.test(token)) {
      number += 1;
      words.push({ key: wordKey({ surah, ayah, word: number }), surah, ayah, text: leading + token });
      leading = '';
      if (number === joinedAt) number += 1;
    } else if (words.length > 0) {
      words[words.length - 1].text += ` ${token}`;
    } else {
      leading += `${token} `;
    }
  }
  return words;
}

export function applyLiveEvent(state: TrackState, event: LiveEvent): TrackState {
  const key = wordKey(event.word);
  if (event.type === 'position') {
    if (!event.sure) return state.trail.length === 0 ? { ...state, guess: key } : state;
    if (state.trail[state.trail.length - 1] === key) return state;
    // A short opening ayah (الٓمٓ) can be over before the engine is sure of it.
    const { guess } = state;
    const opened = guess !== null && guess < key && key - guess < 2_000;
    return { ...state, guess: null, trail: [...state.trail, ...(opened ? [guess] : []), key] };
  }
  const mistakes = new Map(state.mistakes);
  if (event.state === 'cleared') mistakes.delete(event.id);
  else mistakes.set(event.id, { kind: event.kind, state: event.state, key });
  return { ...state, mistakes };
}

/** Fast words the engine steps over still count as recited up to this many. */
const MAX_STEP = 4;
/** A run this short that leads nowhere is the engine finding its place. */
const MAX_STRAY_RUN = 3;

/** Position of a key in the sorted word list; joined words map to their first half. */
function indexOfKey(words: readonly ReciteWord[], key: number): number {
  let low = 0;
  let high = words.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (words[middle].key === key) return middle;
    if (words[middle].key < key) low = middle + 1;
    else high = middle - 1;
  }
  const before = words[high];
  return before && key - before.key === 1 && before.text.includes('بَعْدَمَا') ? high : -1;
}

/** Index of the first word of the ayah that contains this word. */
function ayahStart(words: readonly ReciteWord[], index: number): number {
  const { surah, ayah } = words[index];
  let start = index;
  while (start > 0 && words[start - 1].ayah === ayah && words[start - 1].surah === surah) start -= 1;
  return start;
}

const MARK_STRENGTH: Record<LiveMistakeKind, number> = { added: 0, wrong: 1, missed: 2, skipped: 3 };

/**
 * What was read, against the words shown so far (sorted in mushaf order).
 * Positions outside those words are ignored.
 */
export function readingOf(state: TrackState, words: readonly ReciteWord[]): Reading {
  const read = new Set<number>();
  const marks = new Map<number, WordMark>();
  const trail = state.trail.map((key) => indexOfKey(words, key)).filter((index) => index >= 0);
  if (trail.length === 0) return { read, marks };

  const mistakes = [...state.mistakes.values()].flatMap((mistake) => {
    const index = indexOfKey(words, mistake.key);
    return index >= 0 ? [{ ...mistake, index }] : [];
  });

  // Where the reader jumped over each skipped passage: the largest step that
  // leaves its first words. The engine lingers there for a few words, hearing
  // the next passage already, before it moves on.
  const jumps = new Map<number, { from: number; to: number }>(); // by trail position after the jump
  for (const { kind, index } of mistakes) {
    if (kind !== 'skipped') continue;
    let landing = -1;
    let largest = 1;
    for (let i = 1; i < trail.length; i += 1) {
      const step = trail[i] - trail[i - 1];
      if (trail[i - 1] < index - 2 || trail[i - 1] > index + MAX_STEP) continue;
      if (trail[i] > index && step > largest) {
        landing = i;
        largest = step;
      }
    }
    if (landing < 0) continue;
    let lingered = 0;
    while (landing - 1 - lingered >= 0 && trail[landing - 1 - lingered] >= index) lingered += 1;
    const start = ayahStart(words, trail[landing]);
    const to = trail[landing] - start <= MAX_STEP && start > index ? start : trail[landing] - lingered;
    jumps.set(landing, { from: index, to: Math.max(index + 1, to) });
  }

  // Split the trail where the reader (or the engine) jumped without a skip.
  const runs: number[][] = [[trail[0]]];
  for (let i = 1; i < trail.length; i += 1) {
    const step = trail[i] - trail[i - 1];
    if (jumps.has(i) || (step >= 0 && step <= MAX_STEP)) runs[runs.length - 1].push(trail[i]);
    else runs.push([trail[i]]);
  }
  const longest = Math.max(...runs.map((run) => run.length));
  const kept =
    longest > MAX_STRAY_RUN
      ? runs.filter((run, i) => run.length > MAX_STRAY_RUN || i === runs.length - 1)
      : runs;

  for (const run of kept) {
    // The engine can need a few words to find its place; readers start an ayah
    // at its beginning, so count those words too.
    const start = ayahStart(words, run[0]);
    const from = run[0] - start > MAX_STEP ? run[0] : start;
    for (let i = from; i <= run[0]; i += 1) read.add(words[i].key);
    for (let i = 1; i < run.length; i += 1) {
      const from = run[i] - run[i - 1] <= MAX_STEP ? run[i - 1] + 1 : run[i];
      for (let at = from; at <= run[i]; at += 1) read.add(words[at].key);
    }
  }

  const mark = (index: number, mistake: TrackedMistake) => {
    const { key } = words[index];
    const current = marks.get(key);
    const confirmed = mistake.state === 'confirmed';
    if (
      current &&
      (current.confirmed !== confirmed
        ? current.confirmed
        : MARK_STRENGTH[current.kind] >= MARK_STRENGTH[mistake.kind])
    ) {
      return;
    }
    marks.set(key, { kind: mistake.kind, confirmed });
    read.add(key);
  };

  for (const [landing, { from, to }] of jumps) {
    const skip = mistakes.find((mistake) => mistake.kind === 'skipped' && mistake.index === from);
    for (let i = from; skip && i < to; i += 1) mark(i, skip);
    for (let i = to; i <= trail[landing]; i += 1) read.add(words[i].key);
  }
  for (const mistake of mistakes) {
    if (mistake.kind === 'skipped') continue;
    const inReading = kept.some(
      (run) => mistake.index >= Math.min(...run) - 1 && mistake.index <= Math.max(...run) + 1
    );
    if (inReading) mark(mistake.index, mistake);
  }

  return { read, marks };
}

/** Words the reader goes on after a suspected mistake before it is shown as one. */
const MOVED_ON_WORDS = 3;

/**
 * For the page while reading: the engine only confirms a left-out word at the
 * end, but a reader who has moved on should see it. Going back to correct it
 * makes it a suspicion again. Never used for the score.
 */
export function withPassedMistakes(reading: Reading, { trail }: TrackState): Reading {
  const marks = new Map(reading.marks);
  for (const [key, mark] of marks) {
    if (mark.confirmed || trail.length < MOVED_ON_WORDS) continue;
    if (trail.slice(-MOVED_ON_WORDS).every((at) => at > key)) {
      marks.set(key, { ...mark, confirmed: true });
    }
  }
  return { read: reading.read, marks };
}

/** Counts confirmed mistakes only: a suspicion is not an error. */
export function summarize({ read, marks }: Reading): ReciteSummary {
  let wrong = 0;
  let missed = 0;
  let added = 0;
  for (const { kind, confirmed } of marks.values()) {
    if (!confirmed) continue;
    if (kind === 'wrong') wrong += 1;
    else if (kind === 'added') added += 1;
    else missed += 1;
  }
  const wordsRead = read.size;
  const correct = wordsRead - wrong - missed;
  const share = wordsRead > 0 ? (100 * correct) / (wordsRead + added) : 0;
  const flawless = wrong + missed + added === 0;
  // Never round a reading with a mistake up to 100%.
  const percent = flawless ? Math.round(share) : Math.min(99, Math.round(share));
  return { percent: Math.max(0, percent), wordsRead, wrong, missed, added };
}
