/**
 * Live recitation engine: follows the reader word by word and reports
 * mistakes while they recite.
 *
 * This is the native stub. Tilawa's React Native build is not validated on
 * devices yet, so live following is web-only (see live-engine.web.ts) and the
 * phone app checks the recording after the reader stops.
 */

import { LiveEngineError, type LiveRun, type LiveStartOptions } from './live-engine-types';

export * from './live-engine-types';

export const LIVE_SUPPORTED: boolean = false;

export function isLiveEngineLoaded(): boolean {
  return false;
}

/** Downloads the model once (then cached) and warms it up. */
export async function loadLiveEngine(_onProgress?: (fraction: number) => void): Promise<void> {
  throw new LiveEngineError('failed');
}

/** Call straight from the tap handler: iOS only opens audio during a gesture. */
export function startLive(_options: LiveStartOptions): Promise<LiveRun> {
  return Promise.reject(new LiveEngineError('failed'));
}
