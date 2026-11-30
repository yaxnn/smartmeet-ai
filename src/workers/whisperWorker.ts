import {
  configureWasm,
  initWhisper,
  type WhisperContext,
} from '@fugood/node-whisper-wasm';
import createWhisperNodeModule from '@fugood/node-whisper-wasm/wasm/whisper-node.js';
import whisperWasmUrl from '@fugood/node-whisper-wasm/wasm/whisper-node.wasm?url';
import {
  normalizeWhisperSegments,
  WHISPER_TARGET_SAMPLE_RATE,
  type RawWhisperSegmentLike,
} from '@/lib/browserAudioDecoder';
import { getOrDownloadWhisperModel } from '@/lib/whisperModelCache';

const CHUNK_DURATION_SECONDS = 300; // 5-minute windows keep WASM heap bounded on long files
const CHUNK_SAMPLE_COUNT = CHUNK_DURATION_SECONDS * WHISPER_TARGET_SAMPLE_RATE;

export type WhisperWorkerStage =
  | 'downloading_model'
  | 'initializing_wasm'
  | 'transcribing';

export type WhisperWorkerIncomingMessage =
  | {
      type: 'transcribe';
      requestId: string;
      pcmAudio: Float32Array;
      model?: string;
      language?: string;
    }
  | {
      type: 'cancel';
      requestId: string;
    }
  | {
      type: 'dispose';
    };

export type WhisperWorkerOutgoingMessage =
  | {
      type: 'progress';
      requestId: string;
      stage: WhisperWorkerStage;
      progress: number;
      detail: string;
      loadedBytes?: number;
      totalBytes?: number;
      fromCache?: boolean;
    }
  | {
      type: 'result';
      requestId: string;
      model: string;
      language: string;
      transcript_text: string;
      segments: ReturnType<typeof normalizeWhisperSegments>['segments'];
      duration_seconds: number;
      fromCache: boolean;
    }
  | {
      type: 'error';
      requestId: string;
      message: string;
    };

let wasmConfigured = false;
let activeContext: WhisperContext | null = null;
let activeModelId: string | null = null;
let activeModelFromCache = false;
let activeRunId: string | null = null;
let activeAbortController: AbortController | null = null;
let activeStopTranscription: (() => Promise<void>) | null = null;
const cancelledRequestIds = new Set<string>();

interface WorkerScope {
  postMessage: (message: WhisperWorkerOutgoingMessage) => void;
  addEventListener: (
    type: 'message',
    listener: (event: MessageEvent<WhisperWorkerIncomingMessage>) => void
  ) => void;
}

const workerScope = globalThis as unknown as WorkerScope;

function ensureSingleThreadWasmConfigured() {
  if (wasmConfigured) return;
  configureWasm({
    threads: false,
    worker: false,
    moduleFactory: createWhisperNodeModule,
    wasmPath: whisperWasmUrl,
  });
  wasmConfigured = true;
}

async function getOrCreateWhisperContext(
  requestId: string,
  requestedModel: string | undefined,
  signal: AbortSignal
): Promise<{
  context: WhisperContext;
  modelId: string;
  fromCache: boolean;
}> {
  ensureSingleThreadWasmConfigured();

  const targetModelKey = (requestedModel || 'tiny').trim().toLowerCase() === 'base'
    ? 'base'
    : 'tiny';

  if (activeContext && activeModelId === targetModelKey) {
    return {
      context: activeContext,
      modelId: targetModelKey,
      fromCache: true,
    };
  }

  if (activeContext) {
    await activeContext.release().catch(() => {});
    activeContext = null;
    activeModelId = null;
  }

  const loadedModel = await getOrDownloadWhisperModel(targetModelKey, {
    signal,
    onProgress: (dl) => {
      if (cancelledRequestIds.has(requestId)) return;
      workerScope.postMessage({
        type: 'progress',
        requestId,
        stage: 'downloading_model',
        progress: dl.percent,
        detail: dl.fromCache
          ? `Loaded ${targetModelKey} model from IndexedDB cache`
          : `Downloading ${targetModelKey} quantized model (${Math.round(dl.loadedBytes / (1024 * 1024))} / ${Math.round(dl.totalBytes / (1024 * 1024))} MB)...`,
        loadedBytes: dl.loadedBytes,
        totalBytes: dl.totalBytes,
        fromCache: dl.fromCache,
      });
    },
  });

  if (signal.aborted || cancelledRequestIds.has(requestId)) {
    throw new Error('Transcription canceled.');
  }

  workerScope.postMessage({
    type: 'progress',
    requestId,
    stage: 'initializing_wasm',
    progress: 10,
    detail: 'Initializing single-threaded Whisper.cpp WebAssembly runtime...',
    fromCache: loadedModel.fromCache,
  });

  const modelBlobUrl = URL.createObjectURL(
    new Blob([loadedModel.buffer], { type: 'application/octet-stream' })
  );

  try {
    const context = await initWhisper({
      filePath: modelBlobUrl,
      modelCacheKey: loadedModel.spec.fileName,
      cacheModel: false,
      useGpu: false,
      worker: false,
    });
    activeContext = context;
    activeModelId = loadedModel.spec.id;
    activeModelFromCache = loadedModel.fromCache;
    return {
      context,
      modelId: loadedModel.spec.id,
      fromCache: loadedModel.fromCache,
    };
  } finally {
    URL.revokeObjectURL(modelBlobUrl);
  }
}

async function handleTranscribe(
  msg: Extract<WhisperWorkerIncomingMessage, { type: 'transcribe' }>
) {
  const { requestId, pcmAudio, model, language } = msg;
  activeRunId = requestId;
  activeAbortController = new AbortController();

  try {
    const { context, modelId, fromCache } = await getOrCreateWhisperContext(
      requestId,
      model,
      activeAbortController.signal
    );

    if (cancelledRequestIds.has(requestId)) {
      throw new Error('Transcription canceled.');
    }

    const totalSamples = pcmAudio.length;
    if (totalSamples === 0) {
      throw new Error('Audio stream contains zero PCM samples.');
    }

    const durationSeconds = Number(
      (totalSamples / WHISPER_TARGET_SAMPLE_RATE).toFixed(3)
    );
    const totalChunks = Math.max(1, Math.ceil(totalSamples / CHUNK_SAMPLE_COUNT));
    const collectedRawSegments: RawWhisperSegmentLike[] = [];
    let detectedLanguage = (language || 'auto').trim().toLowerCase() || 'auto';

    for (let chunkIdx = 0; chunkIdx < totalChunks; chunkIdx += 1) {
      if (cancelledRequestIds.has(requestId)) {
        throw new Error('Transcription canceled.');
      }

      const startSample = chunkIdx * CHUNK_SAMPLE_COUNT;
      const endSample = Math.min(totalSamples, startSample + CHUNK_SAMPLE_COUNT);
      const chunkSlice =
        totalChunks === 1 ? pcmAudio : pcmAudio.subarray(startSample, endSample);
      const chunkOffsetMs = Math.round(
        (startSample / WHISPER_TARGET_SAMPLE_RATE) * 1000
      );

      const { stop, promise } = context.transcribeData(chunkSlice, {
        language: detectedLanguage === 'auto' ? undefined : detectedLanguage,
        maxThreads: 1,
        onProgress: (chunkProgress) => {
          if (cancelledRequestIds.has(requestId)) return;
          const clampedChunk = Math.max(0, Math.min(100, chunkProgress));
          const overallProgress = Math.round(
            ((chunkIdx + clampedChunk / 100) / totalChunks) * 100
          );
          workerScope.postMessage({
            type: 'progress',
            requestId,
            stage: 'transcribing',
            progress: overallProgress,
            detail:
              totalChunks > 1
                ? `Transcribing segment window ${chunkIdx + 1} of ${totalChunks} (${overallProgress}%)...`
                : `Transcribing audio in browser WASM (${overallProgress}%)...`,
            fromCache: activeModelFromCache || fromCache,
          });
        },
      });

      activeStopTranscription = stop;
      const chunkResult = await promise;
      activeStopTranscription = null;

      if (chunkResult.isAborted || cancelledRequestIds.has(requestId)) {
        throw new Error('Transcription canceled.');
      }

      if (chunkResult.language && detectedLanguage === 'auto') {
        detectedLanguage = chunkResult.language;
      }

      if (Array.isArray(chunkResult.segments) && chunkResult.segments.length > 0) {
        for (const seg of chunkResult.segments) {
          collectedRawSegments.push({
            text: seg.text,
            t0: (Number(seg.t0) || 0) + chunkOffsetMs,
            t1: (Number(seg.t1) || 0) + chunkOffsetMs,
          });
        }
      } else if (chunkResult.result?.trim()) {
        const chunkEndMs = Math.round(
          (endSample / WHISPER_TARGET_SAMPLE_RATE) * 1000
        );
        collectedRawSegments.push({
          text: chunkResult.result.trim(),
          t0: chunkOffsetMs,
          t1: chunkEndMs,
        });
      }
    }

    const normalized = normalizeWhisperSegments(collectedRawSegments);

    workerScope.postMessage({
      type: 'result',
      requestId,
      model: modelId,
      language: detectedLanguage,
      transcript_text: normalized.transcript_text,
      segments: normalized.segments,
      duration_seconds: durationSeconds,
      fromCache,
    });
  } catch (err) {
    const message =
      err instanceof RangeError || /memory|oom|out of memory/i.test(String(err))
        ? 'Browser WebAssembly ran out of memory while transcribing. Try closing extra tabs or using a shorter recording.'
        : err instanceof Error
          ? err.message
          : 'Browser Whisper.cpp transcription failed.';

    workerScope.postMessage({
      type: 'error',
      requestId,
      message,
    });
  } finally {
    if (activeRunId === requestId) {
      activeRunId = null;
      activeAbortController = null;
      activeStopTranscription = null;
    }
    cancelledRequestIds.delete(requestId);
  }
}

workerScope.addEventListener('message', (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'cancel') {
    cancelledRequestIds.add(msg.requestId);
    if (activeRunId === msg.requestId) {
      activeAbortController?.abort();
      void activeStopTranscription?.().catch(() => {});
    }
    return;
  }

  if (msg.type === 'dispose') {
    activeAbortController?.abort();
    void activeStopTranscription?.().catch(() => {});
    if (activeContext) {
      void activeContext.release().catch(() => {});
      activeContext = null;
      activeModelId = null;
    }
    return;
  }

  if (msg.type === 'transcribe') {
    void handleTranscribe(msg);
  }
});
