import {
  decodeMediaBufferToMono16k,
  fetchMediaBuffer,
} from '@/lib/browserAudioDecoder';
import {
  DEFAULT_BROWSER_WHISPER_MODEL,
  type BrowserWhisperModelId,
} from '@/lib/whisperModelCache';
import type { BackendTranscriptionSegment } from '@/services/transcriptionService';
import type {
  WhisperWorkerOutgoingMessage,
  WhisperWorkerStage,
} from '@/workers/whisperWorker';

export type BrowserTranscriptionStage =
  | 'fetching_media'
  | 'decoding_audio'
  | WhisperWorkerStage
  | 'completed';

export interface BrowserWhisperProgress {
  stage: BrowserTranscriptionStage;
  progress: number; // 0..100
  detail: string;
  loadedBytes?: number;
  totalBytes?: number;
  fromCache?: boolean;
}

export interface BrowserTranscriptionOptions {
  model?: BrowserWhisperModelId | string;
  language?: string;
  signal?: AbortSignal;
  onProgress?: (event: BrowserWhisperProgress) => void;
}

export interface BrowserTranscriptionResult {
  model: string;
  language: string;
  transcript_text: string;
  duration_seconds: number;
  segments: BackendTranscriptionSegment[];
  from_cache: boolean;
}

let sharedWorker: Worker | null = null;
let workerQueue: Promise<unknown> = Promise.resolve();

function getOrCreateWhisperWorker(): Worker {
  if (typeof Worker === 'undefined') {
    throw new Error('Web Workers are not supported in this browser.');
  }
  if (!sharedWorker) {
    sharedWorker = new Worker(
      new URL('../workers/whisperWorker.ts', import.meta.url),
      { type: 'module' }
    );
  }
  return sharedWorker;
}

export function disposeBrowserWhisperWorker(): void {
  if (sharedWorker) {
    sharedWorker.postMessage({ type: 'dispose' });
    sharedWorker.terminate();
    sharedWorker = null;
  }
}

function runInWhisperWorker(
  pcmAudio: Float32Array,
  options: {
    model?: string;
    language?: string;
    signal?: AbortSignal;
    onProgress?: (event: BrowserWhisperProgress) => void;
  }
): Promise<Omit<BrowserTranscriptionResult, 'from_cache'> & { fromCache: boolean }> {
  const worker = getOrCreateWhisperWorker();
  const requestId = `wasm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  return new Promise((resolve, reject) => {
    let settled = false;

    const cleanup = () => {
      worker.removeEventListener('message', handleMessage);
      worker.removeEventListener('error', handleError);
      options.signal?.removeEventListener('abort', handleAbort);
    };

    const handleAbort = () => {
      worker.postMessage({ type: 'cancel', requestId });
      if (!settled) {
        settled = true;
        cleanup();
        reject(new Error('Transcription canceled.'));
      }
    };

    const handleError = (event: ErrorEvent) => {
      if (!settled) {
        settled = true;
        cleanup();
        // Reset potentially crashed worker instance
        sharedWorker?.terminate();
        sharedWorker = null;
        reject(
          new Error(
            event.message ||
              'Whisper WebAssembly worker crashed unexpectedly (possibly out of memory).'
          )
        );
      }
    };

    const handleMessage = (event: MessageEvent<WhisperWorkerOutgoingMessage>) => {
      const data = event.data;
      if (!data || data.requestId !== requestId) return;

      if (data.type === 'progress') {
        options.onProgress?.({
          stage: data.stage,
          progress: data.progress,
          detail: data.detail,
          loadedBytes: data.loadedBytes,
          totalBytes: data.totalBytes,
          fromCache: data.fromCache,
        });
        return;
      }

      if (data.type === 'result') {
        if (!settled) {
          settled = true;
          cleanup();
          options.onProgress?.({
            stage: 'completed',
            progress: 100,
            detail: 'Browser transcription complete.',
            fromCache: data.fromCache,
          });
          resolve({
            model: data.model,
            language: data.language,
            transcript_text: data.transcript_text,
            duration_seconds: data.duration_seconds,
            segments: data.segments,
            fromCache: data.fromCache,
          });
        }
        return;
      }

      if (data.type === 'error') {
        if (!settled) {
          settled = true;
          cleanup();
          reject(new Error(data.message));
        }
      }
    };

    if (options.signal?.aborted) {
      handleAbort();
      return;
    }

    worker.addEventListener('message', handleMessage);
    worker.addEventListener('error', handleError);
    options.signal?.addEventListener('abort', handleAbort, { once: true });

    // Transfer the PCM ArrayBuffer to the Web Worker cleanly with zero copy
    worker.postMessage(
      {
        type: 'transcribe',
        requestId,
        pcmAudio,
        model: options.model || DEFAULT_BROWSER_WHISPER_MODEL,
        language: options.language || 'auto',
      },
      [pcmAudio.buffer]
    );
  });
}

/**
 * Decodes and resamples audio/video media on the main thread (Web Audio API),
 * then executes single-threaded Whisper.cpp WASM transcription inside a dedicated Web Worker.
 * Serialized cleanly so concurrent requests never overload WASM heap memory.
 */
export function transcribeMediaInBrowser(
  source: File | Blob | ArrayBuffer | { url: string; fileName?: string },
  options: BrowserTranscriptionOptions = {}
): Promise<BrowserTranscriptionResult> {
  const job = workerQueue.then(async () => {
    if (options.signal?.aborted) {
      throw new Error('Transcription canceled.');
    }

    options.onProgress?.({
      stage: 'fetching_media',
      progress: 0,
      detail: 'Reading meeting recording...',
    });

    const { buffer, fileName } = await fetchMediaBuffer(source, {
      signal: options.signal,
      onProgress: (_loaded, _total, percent) => {
        options.onProgress?.({
          stage: 'fetching_media',
          progress: percent,
          detail: `Downloading media for browser transcription (${percent}%)...`,
        });
      },
    });

    options.onProgress?.({
      stage: 'decoding_audio',
      progress: 25,
      detail: 'Decoding and resampling audio to 16 kHz mono PCM...',
    });

    const decoded = await decodeMediaBufferToMono16k(buffer, fileName);

    const workerResult = await runInWhisperWorker(decoded.pcm, {
      model: options.model,
      language: options.language,
      signal: options.signal,
      onProgress: options.onProgress,
    });

    return {
      model: workerResult.model,
      language: workerResult.language,
      transcript_text: workerResult.transcript_text,
      duration_seconds:
        workerResult.duration_seconds > 0
          ? workerResult.duration_seconds
          : decoded.durationSeconds,
      segments: workerResult.segments,
      from_cache: workerResult.fromCache,
    };
  });

  // Keep queue advancing even after failures
  workerQueue = job.catch(() => undefined);
  return job;
}
