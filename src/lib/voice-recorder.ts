/**
 * Records a microphone stream in the browser as a voice note that messaging
 * apps can play. Web-only: call it from *.web.ts files.
 */

/** Best first: WhatsApp plays AAC everywhere, Opus/WebM only on some phones. */
const VOICE_TYPES = [
  'audio/mp4;codecs=mp4a.40.2',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/webm;codecs=opus',
  'audio/webm',
];

export interface StreamRecording {
  /** Idempotent; null when nothing was recorded. */
  stop: () => Promise<Blob | null>;
}

export function recordStream(stream: MediaStream): StreamRecording {
  if (typeof MediaRecorder === 'undefined') return { stop: async () => null };
  const mimeType = VOICE_TYPES.find((type) => MediaRecorder.isTypeSupported(type));
  const recorder = new MediaRecorder(stream, {
    ...(mimeType ? { mimeType } : {}),
    audioBitsPerSecond: 48000,
  });
  const chunks: Blob[] = [];
  const finished = new Promise<Blob | null>((resolve) => {
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    recorder.onstop = () => {
      const type = (recorder.mimeType || mimeType || 'audio/webm').split(';')[0];
      resolve(chunks.length > 0 ? new Blob(chunks, { type }) : null);
    };
  });
  recorder.start();
  return {
    stop: () => {
      if (recorder.state !== 'inactive') recorder.stop();
      return finished;
    },
  };
}
