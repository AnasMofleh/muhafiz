/** Shared by the live engine's web and native files. */

/** A word of the Uthmani text; all three are 1-based. */
export interface WordRef {
  surah: number;
  ayah: number;
  word: number;
}

export type LiveMistakeKind = 'wrong' | 'missed' | 'added' | 'skipped';

export type LiveEvent =
  /** The reader has just recited this word; not `sure` while finding the place. */
  | { type: 'position'; word: WordRef; sure: boolean }
  /**
   * `suspected` comes within a second or two; it later becomes `confirmed`,
   * or `cleared` when the reader corrected it or the audio was too unclear.
   */
  | {
      type: 'mistake';
      id: string;
      kind: LiveMistakeKind;
      state: 'suspected' | 'confirmed' | 'cleared';
      word: WordRef;
    };

export interface LivePassage {
  surah: number;
  fromAyah: number;
  toAyah: number;
}

export interface LiveRun {
  /** Stops the microphone, decides every open mistake and returns the take. */
  stop: () => Promise<Blob | null>;
  /** Stops without a result. */
  cancel: () => void;
}

export interface LiveStartOptions {
  /** What the reader is about to recite; null lets the engine find the place. */
  passage: LivePassage | null;
  onEvent: (event: LiveEvent) => void;
  /** Input level from 0 (silence) to 1. */
  onLevel?: (level: number) => void;
  onError: (error: unknown) => void;
}

export type LiveErrorCode = 'mic-denied' | 'mic-unavailable' | 'download' | 'storage' | 'failed';

export class LiveEngineError extends Error {
  readonly code: LiveErrorCode;

  constructor(code: LiveErrorCode, cause?: unknown) {
    super(code);
    this.name = 'LiveEngineError';
    this.code = code;
    this.cause = cause;
  }
}
