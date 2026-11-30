import type { BackendTranscriptionSegment } from '@/services/transcriptionService';

export const WHISPER_TARGET_SAMPLE_RATE = 16_000;
export const MAX_BROWSER_DECODE_FILE_BYTES = 250 * 1024 * 1024;
export const MAX_BROWSER_DECODE_DURATION_SECONDS = 2 * 60 * 60; // 2 hours (~115M floats = ~460 MB max)

export interface DecodedPcmAudio {
  pcm: Float32Array;
  sampleRate: number;
  durationSeconds: number;
  sourceSampleRate: number;
  sourceChannels: number;
}

export interface RawWhisperSegmentLike {
  text: string;
  t0: number; // milliseconds returned by @fugood/node-whisper-wasm TranscribeResult
  t1: number; // milliseconds returned by @fugood/node-whisper-wasm TranscribeResult
}

/**
 * Formats millisecond offset cleanly using the same rules as backend Whisper.cpp output:
 * MM:SS under 1 hour, H:MM:SS at or above 1 hour.
 */
export function formatTimestampMs(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Maps Whisper WASM segments (millisecond t0/t1) onto the exact backend segment
 * schema consumed across SmartMeet AI and stored in public.transcripts.
 */
export function normalizeWhisperSegments(
  rawSegments: RawWhisperSegmentLike[]
): {
  transcript_text: string;
  segments: BackendTranscriptionSegment[];
} {
  const segments: BackendTranscriptionSegment[] = [];
  const textParts: string[] = [];

  for (const item of rawSegments) {
    const content = (item.text ?? '').trim();
    if (!content) continue;

    const startMs = Math.max(0, Math.round(Number(item.t0) || 0));
    const endMs = Math.max(startMs, Math.round(Number(item.t1) || 0));

    segments.push({
      id: null,
      segment_order: segments.length,
      speaker_name: 'Speaker',
      speaker_role: 'Whisper Transcript',
      timestamp_label: formatTimestampMs(startMs),
      start_ms: startMs,
      end_ms: endMs,
      content,
    });
    textParts.push(content);
  }

  return {
    transcript_text: textParts.join(' ').trim(),
    segments,
  };
}

export function resampleLinearMono(
  input: Float32Array,
  sourceRate: number,
  targetRate: number = WHISPER_TARGET_SAMPLE_RATE
): Float32Array {
  if (sourceRate === targetRate || input.length === 0) {
    return input;
  }

  const outputLength = Math.max(
    1,
    Math.round((input.length * targetRate) / sourceRate)
  );
  const output = new Float32Array(outputLength);
  const ratio = sourceRate / targetRate;

  for (let i = 0; i < outputLength; i += 1) {
    const pos = i * ratio;
    const left = Math.floor(pos);
    const right = Math.min(left + 1, input.length - 1);
    const weight = pos - left;
    output[i] = input[left] * (1 - weight) + input[right] * weight;
  }

  return output;
}

function readAscii(view: DataView, offset: number, len: number): string {
  let out = '';
  for (let i = 0; i < len; i += 1) {
    out += String.fromCharCode(view.getUint8(offset + i));
  }
  return out;
}

function readInt24(view: DataView, offset: number): number {
  const b0 = view.getUint8(offset);
  const b1 = view.getUint8(offset + 1);
  const b2 = view.getUint8(offset + 2);
  const val = b0 | (b1 << 8) | (b2 << 16);
  return val & 0x800000 ? val | 0xff000000 : val;
}

/**
 * Fast, worker-safe parser for uncompressed PCM/IEEE-float RIFF WAVE buffers.
 * Returns null for non-WAV or compressed/custom WAV codecs so Web Audio API can decode them.
 */
export function decodeWavBufferToMono16k(
  buffer: ArrayBuffer
): DecodedPcmAudio | null {
  if (buffer.byteLength < 44) return null;
  const view = new DataView(buffer);
  if (readAscii(view, 0, 4) !== 'RIFF' || readAscii(view, 8, 4) !== 'WAVE') {
    return null;
  }

  let offset = 12;
  let audioFormat = 0;
  let channels = 0;
  let sampleRate = 0;
  let blockAlign = 0;
  let bitsPerSample = 0;
  let hasFmt = false;
  let dataOffset = 0;
  let dataSize = 0;

  while (offset + 8 <= view.byteLength) {
    const chunkId = readAscii(view, offset, 4);
    const chunkSize = view.getUint32(offset + 4, true);
    offset += 8;

    if (chunkId === 'fmt ' && chunkSize >= 16 && offset + chunkSize <= view.byteLength) {
      audioFormat = view.getUint16(offset, true);
      channels = view.getUint16(offset + 2, true);
      sampleRate = view.getUint32(offset + 4, true);
      blockAlign = view.getUint16(offset + 12, true);
      bitsPerSample = view.getUint16(offset + 14, true);
      hasFmt = true;
    } else if (chunkId === 'data') {
      dataOffset = offset;
      dataSize = Math.min(chunkSize, Math.max(0, view.byteLength - offset));
      break;
    }

    offset += chunkSize + (chunkSize % 2);
  }

  if (!hasFmt || !dataOffset || !dataSize || !channels || !sampleRate || !blockAlign) {
    return null;
  }

  // Only handle standard uncompressed PCM (1) or IEEE Float (3) natively here;
  // let AudioContext decode compressed WAV codecs (ADPCM, etc.).
  const isPcmInt = audioFormat === 1 && (bitsPerSample === 8 || bitsPerSample === 16 || bitsPerSample === 24 || bitsPerSample === 32);
  const isFloat32 = audioFormat === 3 && bitsPerSample === 32;
  if (!isPcmInt && !isFloat32) {
    return null;
  }

  const durationSeconds = dataSize / (sampleRate * blockAlign);
  if (durationSeconds > MAX_BROWSER_DECODE_DURATION_SECONDS) {
    throw new Error(
      `Audio recording is too long (${Math.round(durationSeconds / 60)} min) for safe browser memory limits (max ${Math.round(MAX_BROWSER_DECODE_DURATION_SECONDS / 60)} min).`
    );
  }

  const bytesPerSample = bitsPerSample / 8;
  const frameCount = Math.floor(dataSize / blockAlign);
  if (frameCount <= 0) {
    throw new Error('The WAV file contains zero audio frames.');
  }

  const mono = new Float32Array(frameCount);
  for (let frame = 0; frame < frameCount; frame += 1) {
    let sum = 0;
    for (let ch = 0; ch < channels; ch += 1) {
      const sampleOffset = dataOffset + frame * blockAlign + ch * bytesPerSample;
      let sample = 0;
      if (isFloat32) {
        sample = view.getFloat32(sampleOffset, true);
      } else if (bitsPerSample === 8) {
        sample = (view.getUint8(sampleOffset) - 128) / 128;
      } else if (bitsPerSample === 16) {
        sample = view.getInt16(sampleOffset, true) / 32768;
      } else if (bitsPerSample === 24) {
        sample = readInt24(view, sampleOffset) / 8388608;
      } else {
        sample = view.getInt32(sampleOffset, true) / 2147483648;
      }
      sum += sample;
    }
    mono[frame] = sum / channels;
  }

  const resampled = resampleLinearMono(mono, sampleRate, WHISPER_TARGET_SAMPLE_RATE);
  return {
    pcm: resampled,
    sampleRate: WHISPER_TARGET_SAMPLE_RATE,
    durationSeconds: Number((resampled.length / WHISPER_TARGET_SAMPLE_RATE).toFixed(3)),
    sourceSampleRate: sampleRate,
    sourceChannels: channels,
  };
}

function mixAudioBufferToMono(audioBuffer: AudioBuffer): Float32Array {
  const length = audioBuffer.length;
  const channels = audioBuffer.numberOfChannels;
  if (channels <= 0 || length <= 0) {
    throw new Error('Decoded media contains no audio samples.');
  }
  const mono = new Float32Array(length);
  for (let ch = 0; ch < channels; ch += 1) {
    const channelData = audioBuffer.getChannelData(ch);
    for (let i = 0; i < length; i += 1) {
      mono[i] += channelData[i] / channels;
    }
  }
  return mono;
}

async function resampleViaOfflineAudioContext(
  audioBuffer: AudioBuffer,
  targetSampleRate: number
): Promise<Float32Array | null> {
  const OfflineCtx =
    typeof window !== 'undefined'
      ? (window.OfflineAudioContext ||
          (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
            .webkitOfflineAudioContext)
      : undefined;

  if (!OfflineCtx) return null;

  const targetLength = Math.max(
    1,
    Math.ceil(audioBuffer.duration * targetSampleRate)
  );
  const offline = new OfflineCtx(1, targetLength, targetSampleRate);
  const source = offline.createBufferSource();
  source.buffer = audioBuffer;
  source.connect(offline.destination);
  source.start(0);
  const rendered = await offline.startRendering();
  return rendered.getChannelData(0);
}

/**
 * Decodes an MP3, WAV, M4A, MP4, or browser-supported MOV buffer into a 16 kHz mono Float32Array.
 */
export async function decodeMediaBufferToMono16k(
  buffer: ArrayBuffer,
  fileName = 'recording'
): Promise<DecodedPcmAudio> {
  if (!buffer || buffer.byteLength === 0) {
    throw new Error('The audio/video file is empty.');
  }

  if (buffer.byteLength > MAX_BROWSER_DECODE_FILE_BYTES) {
    const mb = Math.round(buffer.byteLength / (1024 * 1024));
    const maxMb = Math.round(MAX_BROWSER_DECODE_FILE_BYTES / (1024 * 1024));
    throw new Error(
      `File size (${mb} MB) exceeds the browser transcription memory limit (${maxMb} MB).`
    );
  }

  const directWav = decodeWavBufferToMono16k(buffer);
  if (directWav) {
    return directWav;
  }

  const AudioCtx =
    typeof window !== 'undefined'
      ? (window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext)
      : undefined;

  if (!AudioCtx) {
    throw new Error(
      'Web Audio API is not available in this browser to decode MP3/M4A/MP4/MOV audio.'
    );
  }

  const ctx = new AudioCtx();
  try {
    let decoded: AudioBuffer;
    try {
      // Slice creates a safe copy because decodeAudioData detaches the passed ArrayBuffer
      decoded = await ctx.decodeAudioData(buffer.slice(0));
    } catch (err) {
      const ext = fileName.split('.').pop()?.toUpperCase() || 'media';
      if (err instanceof RangeError || /memory|alloc/i.test(String(err))) {
        throw new Error(
          `Not enough browser memory to decode "${fileName}". Try a shorter recording or lower bitrate file.`
        );
      }
      throw new Error(
        `Your browser could not decode the audio stream in this ${ext} file (some proprietary MOV or multi-track video codecs are not supported in Web Audio). Convert to MP3, WAV, M4A, or AAC MP4 to transcribe in the browser.`
      );
    }

    if (decoded.duration > MAX_BROWSER_DECODE_DURATION_SECONDS) {
      throw new Error(
        `Recording duration (${Math.round(decoded.duration / 60)} min) exceeds safe browser memory limits (${Math.round(MAX_BROWSER_DECODE_DURATION_SECONDS / 60)} min).`
      );
    }

    if (decoded.numberOfChannels <= 0 || decoded.length <= 0) {
      throw new Error('No audio track was found inside this recording.');
    }

    let pcm16k: Float32Array | null = null;
    if (decoded.sampleRate === WHISPER_TARGET_SAMPLE_RATE) {
      pcm16k = mixAudioBufferToMono(decoded);
    } else {
      try {
        pcm16k = await resampleViaOfflineAudioContext(
          decoded,
          WHISPER_TARGET_SAMPLE_RATE
        );
      } catch {
        pcm16k = null;
      }
      if (!pcm16k) {
        const mono = mixAudioBufferToMono(decoded);
        pcm16k = resampleLinearMono(
          mono,
          decoded.sampleRate,
          WHISPER_TARGET_SAMPLE_RATE
        );
      }
    }

    return {
      pcm: pcm16k,
      sampleRate: WHISPER_TARGET_SAMPLE_RATE,
      durationSeconds: Number(
        (pcm16k.length / WHISPER_TARGET_SAMPLE_RATE).toFixed(3)
      ),
      sourceSampleRate: decoded.sampleRate,
      sourceChannels: decoded.numberOfChannels,
    };
  } finally {
    await ctx.close().catch(() => {});
  }
}

export async function fetchMediaBuffer(
  source: File | Blob | ArrayBuffer | { url: string; fileName?: string },
  options: {
    signal?: AbortSignal;
    onProgress?: (loadedBytes: number, totalBytes: number, percent: number) => void;
  } = {}
): Promise<{ buffer: ArrayBuffer; fileName: string }> {
  if (source instanceof ArrayBuffer) {
    return { buffer: source, fileName: 'recording.wav' };
  }
  if (!('url' in source)) {
    const fileName = source instanceof File ? source.name : 'recording';
    if (source.size > MAX_BROWSER_DECODE_FILE_BYTES) {
      const mb = Math.round(source.size / (1024 * 1024));
      const maxMb = Math.round(MAX_BROWSER_DECODE_FILE_BYTES / (1024 * 1024));
      throw new Error(
        `File size (${mb} MB) exceeds the browser transcription limit (${maxMb} MB).`
      );
    }
    const buf = await source.arrayBuffer();
    return { buffer: buf, fileName };
  }

  const res = await fetch(source.url, { signal: options.signal });
  if (!res.ok) {
    throw new Error(`Unable to fetch meeting recording (HTTP ${res.status}).`);
  }

  const headerLen = Number(res.headers.get('content-length') || 0);
  if (headerLen > MAX_BROWSER_DECODE_FILE_BYTES) {
    throw new Error(
      `Recording size (${Math.round(headerLen / (1024 * 1024))} MB) exceeds the browser transcription limit.`
    );
  }

  let buffer: ArrayBuffer;
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      loaded += value.byteLength;
      if (loaded > MAX_BROWSER_DECODE_FILE_BYTES) {
        await reader.cancel().catch(() => {});
        throw new Error('Recording exceeds the browser transcription memory limit.');
      }
      chunks.push(value);
      const total = Math.max(headerLen, loaded);
      options.onProgress?.(
        loaded,
        total,
        total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 0
      );
    }
    const combined = new Uint8Array(loaded);
    let offset = 0;
    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.byteLength;
    }
    buffer = combined.buffer;
  } else {
    buffer = await res.arrayBuffer();
  }

  return {
    buffer,
    fileName: source.fileName || 'recording',
  };
}
