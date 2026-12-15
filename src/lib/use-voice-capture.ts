/** Records one take for checking after the reader stops (phone app). */

import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio';
import { useMemo } from 'react';

import type { RecordingInput } from '@/lib/asr';
import { LiveEngineError } from '@/lib/live-engine';

export interface VoiceCapture {
  start: () => Promise<void>;
  /** Null when nothing was recorded. */
  stop: () => Promise<RecordingInput | null>;
}

export function useVoiceCapture(): VoiceCapture {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  return useMemo(
    () => ({
      start: async () => {
        const permission = await requestRecordingPermissionsAsync();
        if (!permission.granted) throw new LiveEngineError('mic-denied');
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await recorder.prepareToRecordAsync();
        recorder.record();
      },
      stop: async () => {
        await recorder.stop();
        await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
        return recorder.uri ? { uri: recorder.uri, mimeType: 'audio/m4a' } : null;
      },
    }),
    [recorder]
  );
}
