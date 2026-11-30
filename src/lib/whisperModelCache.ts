export type BrowserWhisperModelId = 'tiny' | 'base';

export interface WhisperModelSpec {
  id: BrowserWhisperModelId;
  fileName: string;
  label: string;
  url: string;
  approxSizeBytes: number;
  quantization: string;
  multilingual: boolean;
}

export interface ModelDownloadProgress {
  loadedBytes: number;
  totalBytes: number;
  percent: number;
  fromCache: boolean;
}

export interface LoadedWhisperModel {
  spec: WhisperModelSpec;
  buffer: ArrayBuffer;
  byteLength: number;
  fromCache: boolean;
  persistedInIndexedDb: boolean;
}

export const BROWSER_WHISPER_MODELS: Record<BrowserWhisperModelId, WhisperModelSpec> = {
  tiny: {
    id: 'tiny',
    fileName: 'ggml-tiny-q5_1.bin',
    label: 'Multilingual Tiny (Quantized Q5_1 · ~32 MB)',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny-q5_1.bin',
    approxSizeBytes: 32_152_673,
    quantization: 'q5_1',
    multilingual: true,
  },
  base: {
    id: 'base',
    fileName: 'ggml-base-q5_1.bin',
    label: 'Multilingual Base (Quantized Q5_1 · ~60 MB)',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base-q5_1.bin',
    approxSizeBytes: 59_707_625,
    quantization: 'q5_1',
    multilingual: true,
  },
};

export const DEFAULT_BROWSER_WHISPER_MODEL: BrowserWhisperModelId = 'tiny';

const DB_NAME = 'smartmeet-whisper-models';
const DB_VERSION = 1;
const STORE_NAME = 'models';
const MIN_VALID_MODEL_BYTES = 1_000_000;

interface CachedModelRecord {
  cacheKey: string;
  modelId: BrowserWhisperModelId;
  url: string;
  byteLength: number;
  downloadedAt: string;
  buffer: ArrayBuffer;
}

export function resolveBrowserWhisperModelSpec(
  requested?: string | null
): WhisperModelSpec {
  const normalized = (requested || '').trim().toLowerCase();
  if (normalized === 'base') {
    return BROWSER_WHISPER_MODELS.base;
  }
  return BROWSER_WHISPER_MODELS.tiny;
}

function getCacheKey(spec: WhisperModelSpec): string {
  return `${spec.id}:${spec.fileName}`;
}

function openModelDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'cacheKey' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readModelFromIndexedDb(
  spec: WhisperModelSpec
): Promise<ArrayBuffer | null> {
  const db = await openModelDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(getCacheKey(spec));
      req.onsuccess = () => {
        const record = req.result as CachedModelRecord | undefined;
        if (
          record &&
          record.buffer instanceof ArrayBuffer &&
          record.buffer.byteLength >= MIN_VALID_MODEL_BYTES
        ) {
          resolve(record.buffer);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    } catch {
      db.close();
      resolve(null);
    }
  });
}

async function writeModelToIndexedDb(
  spec: WhisperModelSpec,
  buffer: ArrayBuffer
): Promise<boolean> {
  const db = await openModelDb();
  if (!db) return false;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const record: CachedModelRecord = {
        cacheKey: getCacheKey(spec),
        modelId: spec.id,
        url: spec.url,
        byteLength: buffer.byteLength,
        downloadedAt: new Date().toISOString(),
        buffer,
      };
      const req = store.put(record);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
      tx.oncomplete = () => db.close();
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function isWhisperModelCached(
  modelId: BrowserWhisperModelId = DEFAULT_BROWSER_WHISPER_MODEL
): Promise<boolean> {
  const spec = resolveBrowserWhisperModelSpec(modelId);
  const existing = await readModelFromIndexedDb(spec);
  return Boolean(existing);
}

export async function clearCachedWhisperModels(): Promise<void> {
  const db = await openModelDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.clear();
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      tx.oncomplete = () => db.close();
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

/**
 * Loads a quantized Whisper GGML model from IndexedDB if cached, or lazily streams
 * it from Hugging Face with real download progress reporting and caches it in IndexedDB.
 */
export async function getOrDownloadWhisperModel(
  modelId?: string | null,
  options: {
    signal?: AbortSignal;
    onProgress?: (progress: ModelDownloadProgress) => void;
    fetchImpl?: typeof fetch;
  } = {}
): Promise<LoadedWhisperModel> {
  const spec = resolveBrowserWhisperModelSpec(modelId);
  const cachedBuffer = await readModelFromIndexedDb(spec);
  if (cachedBuffer) {
    options.onProgress?.({
      loadedBytes: cachedBuffer.byteLength,
      totalBytes: cachedBuffer.byteLength,
      percent: 100,
      fromCache: true,
    });
    return {
      spec,
      buffer: cachedBuffer,
      byteLength: cachedBuffer.byteLength,
      fromCache: true,
      persistedInIndexedDb: true,
    };
  }

  const doFetch = options.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await doFetch(spec.url, {
      method: 'GET',
      mode: 'cors',
      signal: options.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Model download canceled.');
    }
    throw new Error(
      `Failed to download Whisper model (${spec.fileName}). Check your internet connection or CORS access.`
    );
  }

  if (!response.ok) {
    throw new Error(
      `Failed to download Whisper model (${spec.fileName}): HTTP ${response.status}.`
    );
  }

  const headerLength = Number(response.headers.get('content-length') || 0);
  const expectedTotal =
    Number.isFinite(headerLength) && headerLength > 0
      ? headerLength
      : spec.approxSizeBytes;

  let buffer: ArrayBuffer;
  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let loadedBytes = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (options.signal?.aborted) {
        await reader.cancel().catch(() => {});
        throw new Error('Model download canceled.');
      }
      chunks.push(value);
      loadedBytes += value.byteLength;
      const totalBytes = Math.max(expectedTotal, loadedBytes);
      const percent = Math.min(99, Math.round((loadedBytes / totalBytes) * 100));
      options.onProgress?.({
        loadedBytes,
        totalBytes,
        percent,
        fromCache: false,
      });
    }

    const combined = new Uint8Array(loadedBytes);
    let offset = 0;
    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.byteLength;
    }
    buffer = combined.buffer;
  } else {
    buffer = await response.arrayBuffer();
  }

  if (buffer.byteLength < MIN_VALID_MODEL_BYTES) {
    throw new Error(
      `Downloaded model file (${spec.fileName}) looks incomplete (${buffer.byteLength} bytes).`
    );
  }

  const persisted = await writeModelToIndexedDb(spec, buffer);
  options.onProgress?.({
    loadedBytes: buffer.byteLength,
    totalBytes: buffer.byteLength,
    percent: 100,
    fromCache: false,
  });

  return {
    spec,
    buffer,
    byteLength: buffer.byteLength,
    fromCache: false,
    persistedInIndexedDb: persisted,
  };
}
