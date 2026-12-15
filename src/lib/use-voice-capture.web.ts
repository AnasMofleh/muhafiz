/** Records one take for checking after the reader stops (web). */

import { useState } from 'react';

import type { RecordingInput } from '@/lib/asr';
import { LiveEngineError } from '@/lib/live-engine';

import type { VoiceCapture } from './use-voice-capture';
import { recordStream, type StreamRecording } from './voice-recorder';

function createCapture(): VoiceCapture {
  let stream: MediaStream | null = null;
  let recording: StreamRecording | null = null;
  return {
    start: async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (error) {
        const denied = error instanceof Error && error.name === 'NotAllowedError';
        throw new LiveEngineError(denied ? 'mic-denied' : 'mic-unavailable', error);
      }
      recording = recordStream(stream);
    },
    stop: async (): Promise<RecordingInput | null> => {
      const blob = (await recording?.stop()) ?? null;
      stream?.getTracks().forEach((track) => track.stop());
      stream = null;
      recording = null;
      return blob ? { blob } : null;
    },
  };
}

export function useVoiceCapture(): VoiceCapture {
  const [capture] = useState(createCapture);
  return capture;
}
