import { DAILY_ASR_QUOTA, useAsrStore } from '@/store/asr';

const GROQ_TRANSCRIPTION_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';

export type AsrErrorCode =
  | 'missing-key'
  | 'too-short'
  | 'quota'
  | 'request-failed';

/** Error with a message that is safe to show directly in the UI. */
export class AsrError extends Error {
  readonly code: AsrErrorCode;

  constructor(code: AsrErrorCode, message: string) {
    super(message);
    this.name = 'AsrError';
    this.code = code;
  }
}

/** Minimal shape of an expo-audio recording on native or web. */
export type RecordingInput = { uri: string; mimeType: string } | { blob: Blob };

const MISSING_KEY_MESSAGE = 'Check your Groq API key in settings';
const TOO_SHORT_MESSAGE = 'Recording too short';

// ---------------------------------------------------------------------------
// Groq Whisper
// ---------------------------------------------------------------------------

function buildFormData(recording: RecordingInput): FormData {
  const form = new FormData();

  if ('blob' in recording) {
    const mimeType = recording.blob.type || 'audio/webm';
    const extension = mimeType.includes('mp4')
      ? 'm4a'
      : mimeType.includes('ogg')
        ? 'ogg'
        : mimeType.includes('wav')
          ? 'wav'
          : 'webm';
    form.append('file', recording.blob, `audio.${extension}`);
  } else {
    // React Native's FormData accepts this file descriptor shape.
    form.append(
      'file',
      {
        uri: recording.uri,
        name: 'audio',
        type: recording.mimeType || 'audio/m4a',
      } as unknown as Blob
    );
  }

  // No `prompt` with the expected ayahs: it nudges Whisper to write the right
  // word even when the reader said something else.
  form.append('model', 'whisper-large-v3');
  form.append('language', 'ar');
  form.append('temperature', '0');
  form.append('response_format', 'json');

  return form;
}

async function transcribeWithGroq(form: FormData, apiKey: string): Promise<string> {
  let response: Response;

  try {
    response = await fetch(GROQ_TRANSCRIPTION_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
    });
  } catch {
    throw new AsrError(
      'request-failed',
      'Could not reach the transcription service. Check your connection and try again.'
    );
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new AsrError('missing-key', MISSING_KEY_MESSAGE);
    }
    if (response.status === 429) {
      throw new AsrError(
        'quota',
        'Groq rate limit reached. Try again later.'
      );
    }
    throw new AsrError(
      'request-failed',
      `Transcription failed (${response.status}). Please try again.`
    );
  }

  let data: { text?: string };

  try {
    data = (await response.json()) as { text?: string };
  } catch {
    throw new AsrError('request-failed', 'Transcription failed. Please try again.');
  }

  const transcript = (data.text ?? '').trim();

  if (!transcript) {
    throw new AsrError('too-short', TOO_SHORT_MESSAGE);
  }

  return transcript;
}

/** Throws what would stop a check, so the reader hears it before reciting. */
export function assertCanTranscribe(): void {
  const { groqKey, canUseQuota } = useAsrStore.getState();
  if (!groqKey.trim()) throw new AsrError('missing-key', MISSING_KEY_MESSAGE);
  if (!canUseQuota()) {
    throw new AsrError('quota', `Daily limit reached (${DAILY_ASR_QUOTA} checks a day)`);
  }
}

/**
 * Transcribes a recitation with Groq Whisper. Sends the recording URI on
 * native and the recorded blob on web.
 */
export async function transcribe(recording: RecordingInput): Promise<string> {
  if ('blob' in recording && recording.blob.size < 1000) {
    throw new AsrError('too-short', TOO_SHORT_MESSAGE);
  }

  assertCanTranscribe();

  const { groqKey, recordCheck } = useAsrStore.getState();
  const transcript = await transcribeWithGroq(buildFormData(recording), groqKey.trim());
  recordCheck();
  return transcript;
}
