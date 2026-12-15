/**
 * Live recitation engine for the web, built on Tilawa (tilawa.dev): an
 * offline streaming model that follows the reader word by word. Everything
 * runs in the browser; audio never leaves the device.
 *
 * The code and the model (25-70 MB) are only fetched when the reader starts
 * reciting, and then stay in the browser cache.
 */

import type { Tilawa } from '@tilawa/core/web';

import {
  LiveEngineError,
  type LiveErrorCode,
  type LiveEvent,
  type LiveMistakeKind,
  type LiveRun,
  type LiveStartOptions,
} from './live-engine-types';
import { recordStream } from './voice-recorder';

export * from './live-engine-types';

export const LIVE_SUPPORTED: boolean = true;

type TilawaModule = typeof import('@tilawa/core/web');

let api: TilawaModule | null = null;
let engine: Tilawa | null = null;
let loading: Promise<void> | null = null;
const progressListeners = new Set<(fraction: number) => void>();

const MISTAKE_KINDS: Partial<Record<string, LiveMistakeKind>> = {
  wrong_word: 'wrong',
  omitted_word: 'missed',
  added_word: 'added',
  skipped_passage: 'skipped',
};

function codeOf(error: unknown): LiveErrorCode {
  if (!(error instanceof Error)) return 'failed';
  switch (error.name) {
    case 'MicrophoneError':
      return (error as { reason?: string }).reason === 'denied' ? 'mic-denied' : 'mic-unavailable';
    case 'ModelBudgetError':
      return 'storage';
    case 'TilawaLoadError':
    case 'ModelIntegrityError':
      return 'download';
    default:
      return 'failed';
  }
}

export function isLiveEngineLoaded(): boolean {
  return engine !== null;
}

export async function loadLiveEngine(onProgress?: (fraction: number) => void): Promise<void> {
  if (engine) return;
  if (onProgress) progressListeners.add(onProgress);
  loading ??= (async () => {
    try {
      api = await import('@tilawa/core/web');
      engine = await api.createTilawa({
        telemetry: false,
        onProgress: (progress) => {
          if (progress.stage !== 'model') return;
          progressListeners.forEach((listener) => listener(progress.fraction));
        },
      });
    } catch (error) {
      loading = null; // allow a retry
      throw new LiveEngineError(error instanceof TypeError ? 'download' : codeOf(error), error);
    }
  })();
  try {
    await loading;
  } finally {
    if (onProgress) progressListeners.delete(onProgress);
  }
}

export async function startLive(options: LiveStartOptions): Promise<LiveRun> {
  if (!api || !engine) throw new LiveEngineError('failed');
  let prepared: ReturnType<TilawaModule['prepareMicrophone']>;
  try {
    prepared = api.prepareMicrophone(); // must run before the first await (iOS)
  } catch (error) {
    throw new LiveEngineError(codeOf(error), error);
  }

  // Confirm a mistake once the next word has started, not after a fixed delay.
  const policy = { confirm: { after: 'next-word' } } as const;
  const session = options.passage
    ? engine.startMemorization(options.passage, policy)
    : engine.startFreeRecitation(policy);

  session.subscribe((event) => {
    const mapped = toLiveEvent(event);
    if (mapped) options.onEvent(mapped);
  });

  try {
    // Keep the take as a voice note, from the same microphone stream.
    const stream = await prepared.stream;
    const recording = recordStream(stream);
    const microphone = await engine.listen(session, {
      prepared,
      onLevel: (db) => options.onLevel?.(Math.min(1, Math.max(0, (db + 60) / 50))),
      onError: options.onError,
    });
    return {
      stop: async () => {
        const blob = await recording.stop();
        await microphone.stop(); // ends the session: its last events arrive here
        session.dispose();
        return blob;
      },
      cancel: () => {
        session.dispose();
        void recording.stop();
        void microphone.stop();
      },
    };
  } catch (error) {
    prepared.release();
    session.dispose();
    const denied = error instanceof Error && error.name === 'NotAllowedError';
    const missing = error instanceof Error && error.name === 'NotFoundError';
    throw new LiveEngineError(
      denied ? 'mic-denied' : missing ? 'mic-unavailable' : codeOf(error),
      error
    );
  }
}

type EngineEvent = Parameters<Parameters<ReturnType<Tilawa['startFreeRecitation']>['subscribe']>[0]>[0];

function toLiveEvent(event: EngineEvent): LiveEvent | null {
  if (event.type === 'position') {
    const best = event.state === 'lost' ? undefined : event.observed[0];
    return best ? { type: 'position', word: best.word, sure: event.state === 'locked' } : null;
  }
  if (event.type === 'checker') {
    const kind = MISTAKE_KINDS[event.errorClass];
    if (!kind) return null;
    return {
      type: 'mistake',
      id: event.id,
      kind,
      state:
        event.state === 'suspected' || event.state === 'confirmed' ? event.state : 'cleared',
      word: event.location,
    };
  }
  return null;
}
