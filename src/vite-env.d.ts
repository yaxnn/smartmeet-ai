/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_MAX_UPLOAD_MB?: string;
  readonly VITE_BACKEND_API_URL?: string;
  readonly VITE_TRANSCRIPTION_MODE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module '@fugood/node-whisper-wasm/wasm/whisper-node.js' {
  const createWhisperNodeModule: (moduleArg?: Record<string, unknown>) => Promise<unknown>;
  export default createWhisperNodeModule;
}

declare module '*.wasm?url' {
  const src: string;
  export default src;
}
