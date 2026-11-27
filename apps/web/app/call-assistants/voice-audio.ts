const SAMPLE_RATE = 16_000;
export const RECORDING_SECONDS = 12;
const MAX_SAMPLES = SAMPLE_RATE * RECORDING_SECONDS;

export async function startVoiceCapture(
  signal: AbortSignal,
  onRecording: (clip: Blob) => void,
  onError: () => void,
) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    stream.getTracks().forEach((track) => track.stop());
  };
  if (signal.aborted) {
    release();
    return null;
  }

  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream);
  } catch (error) {
    release();
    throw error;
  }

  let timer: number | undefined;
  const chunks: Blob[] = [];

  function stop() {
    window.clearTimeout(timer);
    try {
      if (recorder.state !== "inactive") recorder.stop();
    } finally {
      release();
    }
  }

  function detach() {
    signal.removeEventListener("abort", discard);
    recorder.ondataavailable = recorder.onerror = recorder.onstop = null;
  }

  function discard() {
    detach();
    chunks.length = 0;
    stop();
  }

  signal.addEventListener("abort", discard, { once: true });
  recorder.ondataavailable = ({ data }) => { if (data.size) chunks.push(data); };
  recorder.onstop = () => {
    detach();
    window.clearTimeout(timer);
    release();
    onRecording(new Blob(chunks, { type: recorder.mimeType || chunks[0]?.type }));
    chunks.length = 0;
  };
  recorder.onerror = () => {
    discard();
    onError();
  };

  try {
    recorder.start();
    timer = window.setTimeout(stop, RECORDING_SECONDS * 1000);
  } catch (error) {
    discard();
    throw error;
  }
  return stop;
}

export async function encodeVoiceClip(clip: Blob): Promise<string> {
  if (!clip.size || clip.size > 2 * 1024 * 1024) throw new Error("Invalid recording size.");

  // Offline decoding resamples the browser's native recording to the API's rate.
  const context = new OfflineAudioContext(1, MAX_SAMPLES, SAMPLE_RATE);
  const decoded = await context.decodeAudioData(await clip.arrayBuffer());
  const samples = Math.min(decoded.length, MAX_SAMPLES);
  if (!samples || !decoded.numberOfChannels) throw new Error("Empty recording.");
  const channels = Array.from({ length: decoded.numberOfChannels }, (_, index) => decoded.getChannelData(index));

  const bytes = new Uint8Array(44 + samples * 2);
  const header = new DataView(bytes.buffer);
  const encoder = new TextEncoder();
  bytes.set(encoder.encode("RIFF"), 0);
  header.setUint32(4, bytes.length - 8, true);
  bytes.set(encoder.encode("WAVEfmt "), 8);
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 1, true);
  header.setUint32(24, SAMPLE_RATE, true);
  header.setUint32(28, SAMPLE_RATE * 2, true);
  header.setUint16(32, 2, true);
  header.setUint16(34, 16, true);
  bytes.set(encoder.encode("data"), 36);
  header.setUint32(40, samples * 2, true);

  for (let i = 0; i < samples; i += 1) {
    let average = 0;
    for (const channel of channels) average += channel[i] / channels.length;
    const sample = Math.max(-1, Math.min(1, average));
    header.setInt16(44 + i * 2, sample * (sample < 0 ? 32768 : 32767), true);
  }

  // Encode in bounded chunks to stay below browser function-argument limits.
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(binary);
}
