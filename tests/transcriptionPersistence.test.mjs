import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import esbuild from 'esbuild';

const REPO_ROOT = process.cwd();
const TEMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'smartmeet-persistence-test-'));
const BUNDLE_PATH = path.join(TEMP_DIR, 'transcription-service-bundle.mjs');
const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_USER_ID = '99999999-9999-4999-8999-999999999999';
const OWNED_MEETING_ID = '22222222-2222-4222-8222-222222222222';
const UNOWNED_MEETING_ID = '33333333-3333-4333-8333-333333333333';

function makeJwt(sub) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      sub,
      aud: 'authenticated',
      role: 'authenticated',
      email: 'tester@smartmeet.local',
      exp: Math.floor(Date.now() / 1000) + 3600,
    })
  ).toString('base64url');
  return `${header}.${payload}.sig`;
}

const OWNER_TOKEN = makeJwt(USER_ID);

// Polyfill minimal browser storage for @supabase/supabase-js in Node
const memStorage = new Map();
globalThis.localStorage = {
  getItem: (k) => (memStorage.has(k) ? memStorage.get(k) : null),
  setItem: (k, v) => memStorage.set(k, String(v)),
  removeItem: (k) => memStorage.delete(k),
  clear: () => memStorage.clear(),
};
globalThis.window = globalThis;

function buildSegments(prefix, count) {
  return Array.from({ length: count }, (_, idx) => ({
    id: null,
    segment_order: idx,
    speaker_name: 'Speaker',
    speaker_role: 'Whisper Transcript',
    timestamp_label: `00:${String(idx % 60).padStart(2, '0')}`,
    start_ms: idx * 1000,
    end_ms: (idx + 1) * 1000,
    content: `${prefix} segment ${idx}`,
  }));
}

let mockWhisperSegments = buildSegments('New', 5);
let mockWhisperText = mockWhisperSegments.map((s) => s.content).join(' ');

globalThis.__setMockWhisperOutput = (segs, text) => {
  mockWhisperSegments = segs;
  mockWhisperText = text ?? segs.map((s) => s.content).join(' ');
};

const store = {
  meetings: new Map(),
  transcripts: new Map(),
  rpcDelayMs: 0,
  onRpcInFlight: null,
  faults: {
    failSegmentInsertInRpc: false,
    failMeetingUpdateInRpc: false,
    failRefreshAfterAbort: false,
    commitBeforeAbortResponse: false,
  },
  audit: {
    rpcCalls: 0,
    lastRpcArgs: null,
    legacyTranscriptDeleteCalls: 0,
    legacyTranscriptInsertCalls: 0,
    lockQueue: Promise.resolve(),
    activeLocks: 0,
    maxConcurrentLocksObserved: 0,
  },
};

function seedMeetings() {
  store.meetings.clear();
  store.transcripts.clear();
  store.meetings.set(OWNED_MEETING_ID, {
    id: OWNED_MEETING_ID,
    user_id: USER_ID,
    audio_file_name: 'meeting.wav',
    media_storage_path: `${USER_ID}/${OWNED_MEETING_ID}/meeting.wav`,
    media_duration_seconds: 60,
    duration_minutes: 1,
    transcription_status: 'completed',
    transcription_error: '',
    transcription_model: 'tiny',
    transcription_language: 'en',
    transcript_text: 'prior A prior B',
    transcribed_at: '2026-11-29T10:00:00.000Z',
  });
  store.transcripts.set(OWNED_MEETING_ID, [
    {
      id: 'aaaa0000-0000-4000-8000-000000000001',
      meeting_id: OWNED_MEETING_ID,
      segment_order: 0,
      speaker_name: 'Speaker',
      speaker_role: 'Whisper Transcript',
      timestamp_label: '00:00',
      start_ms: 0,
      end_ms: 1000,
      content: 'prior A',
    },
    {
      id: 'aaaa0000-0000-4000-8000-000000000002',
      meeting_id: OWNED_MEETING_ID,
      segment_order: 1,
      speaker_name: 'Speaker',
      speaker_role: 'Whisper Transcript',
      timestamp_label: '00:01',
      start_ms: 1000,
      end_ms: 2000,
      content: 'prior B',
    },
  ]);

  // Another user's meeting
  store.meetings.set(UNOWNED_MEETING_ID, {
    id: UNOWNED_MEETING_ID,
    user_id: OTHER_USER_ID,
    audio_file_name: 'other.wav',
    media_storage_path: `${OTHER_USER_ID}/${UNOWNED_MEETING_ID}/other.wav`,
    media_duration_seconds: 30,
    duration_minutes: 1,
    transcription_status: 'completed',
    transcription_error: '',
    transcription_model: 'tiny',
    transcription_language: 'en',
    transcript_text: 'confidential',
    transcribed_at: '2026-11-29T09:00:00.000Z',
  });
  store.transcripts.set(UNOWNED_MEETING_ID, [
    {
      id: 'cccc0000-0000-4000-8000-000000000001',
      meeting_id: UNOWNED_MEETING_ID,
      segment_order: 0,
      speaker_name: 'Speaker',
      speaker_role: 'Whisper Transcript',
      timestamp_label: '00:00',
      start_ms: 0,
      end_ms: 1000,
      content: 'confidential',
    },
  ]);

  store.rpcDelayMs = 0;
  store.onRpcInFlight = null;
  store.faults = {
    failSegmentInsertInRpc: false,
    failMeetingUpdateInRpc: false,
    failRefreshAfterAbort: false,
    commitBeforeAbortResponse: false,
  };
  store.audit.rpcCalls = 0;
  store.audit.lastRpcArgs = null;
  store.audit.legacyTranscriptDeleteCalls = 0;
  store.audit.legacyTranscriptInsertCalls = 0;
  store.audit.activeLocks = 0;
  store.audit.maxConcurrentLocksObserved = 0;
  mockWhisperSegments = buildSegments('New', 5);
  mockWhisperText = mockWhisperSegments.map((s) => s.content).join(' ');
}

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
}

function sendJson(res, status, data) {
  if (res.writableEnded || res.destroyed) return;
  res.writeHead(status, {
    'Content-Type': 'application/json',
    Connection: 'close',
  });
  res.end(JSON.stringify(data));
}

function runWithMeetingLock(fn) {
  const prev = store.audit.lockQueue;
  let release;
  store.audit.lockQueue = new Promise((r) => {
    release = r;
  });
  return prev.then(async () => {
    store.audit.activeLocks += 1;
    store.audit.maxConcurrentLocksObserved = Math.max(
      store.audit.maxConcurrentLocksObserved,
      store.audit.activeLocks
    );
    try {
      return await fn();
    } finally {
      store.audit.activeLocks -= 1;
      release();
    }
  });
}

let clockTick = 1;
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  const p = url.pathname;

  if (req.method === 'GET' && p === '/auth/v1/user') {
    return sendJson(res, 200, { id: USER_ID, email: 'tester@smartmeet.local' });
  }

  if (p === '/rest/v1/meetings') {
    const idFilter = url.searchParams.get('id')?.replace('eq.', '') || OWNED_MEETING_ID;
    const meeting = store.meetings.get(idFilter);
    const isSingle = (req.headers.accept || '').includes('vnd.pgrst.object');

    if (req.method === 'GET') {
      if (store.faults.failRefreshAfterAbort && store.audit.rpcCalls > 0) {
        return sendJson(res, 503, { message: 'Simulated network disconnect during reconciliation' });
      }
      if (!meeting || meeting.user_id !== USER_ID) {
        return sendJson(res, 200, isSingle ? null : []);
      }
      return sendJson(res, 200, isSingle ? { ...meeting } : [{ ...meeting }]);
    }

    if (req.method === 'PATCH') {
      if (!meeting || meeting.user_id !== USER_ID) {
        return sendJson(res, 404, { message: 'Meeting not found' });
      }
      const body = JSON.parse((await readBody(req)) || '{}');
      Object.assign(meeting, body);
      return sendJson(res, 200, isSingle ? { ...meeting } : [{ ...meeting }]);
    }
  }

  if (p === '/rest/v1/transcripts') {
    const meetingId = url.searchParams.get('meeting_id')?.replace('eq.', '') || OWNED_MEETING_ID;
    const meeting = store.meetings.get(meetingId);

    if (req.method === 'GET') {
      if (store.faults.failRefreshAfterAbort && store.audit.rpcCalls > 0) {
        return sendJson(res, 503, { message: 'Simulated network disconnect during reconciliation' });
      }
      if (!meeting || meeting.user_id !== USER_ID) {
        return sendJson(res, 200, []);
      }
      return sendJson(
        res,
        200,
        [...(store.transcripts.get(meetingId) || [])].sort(
          (a, b) => a.segment_order - b.segment_order
        )
      );
    }
    if (req.method === 'DELETE') {
      store.audit.legacyTranscriptDeleteCalls += 1;
      return sendJson(res, 500, { message: 'Legacy DELETE should not be called in RPC mode' });
    }
    if (req.method === 'POST') {
      store.audit.legacyTranscriptInsertCalls += 1;
      return sendJson(res, 500, { message: 'Legacy INSERT should not be called in RPC mode' });
    }
  }

  if (req.method === 'POST' && p === '/rest/v1/rpc/replace_meeting_transcription') {
    store.audit.rpcCalls += 1;
    const raw = await readBody(req);
    const args = JSON.parse(raw || '{}');
    store.audit.lastRpcArgs = args;

    return runWithMeetingLock(async () => {
      const meeting = store.meetings.get(args.p_meeting_id);
      if (!meeting || meeting.user_id !== USER_ID) {
        return sendJson(res, 403, {
          code: '42501',
          message: 'Meeting not found or access denied.',
        });
      }

      if (!args.p_model || !String(args.p_model).trim()) {
        return sendJson(res, 400, { code: '22023', message: 'Transcription model is required.' });
      }
      if (!Array.isArray(args.p_segments)) {
        return sendJson(res, 400, {
          code: '22023',
          message: 'Segments payload must be a JSON array.',
        });
      }

      for (const seg of args.p_segments) {
        if (
          !seg ||
          typeof seg !== 'object' ||
          !String(seg.content || '').trim() ||
          typeof seg.start_ms !== 'number' ||
          seg.start_ms < 0 ||
          typeof seg.end_ms !== 'number' ||
          seg.end_ms < seg.start_ms
        ) {
          return sendJson(res, 400, {
            code: '22023',
            message: 'Invalid transcript segment payload.',
          });
        }
      }

      // Stage shadow copies so failures simulate real PG transaction rollback cleanly
      const nextRows = args.p_segments.map((seg, idx) => ({
        id: `dddd0000-0000-4000-8000-${String(clockTick * 1000 + idx).padStart(12, '0')}`,
        meeting_id: meeting.id,
        speaker_name: seg.speaker_name || 'Speaker',
        speaker_role: seg.speaker_role || 'Whisper Transcript',
        timestamp_label: seg.timestamp_label || '00:00',
        segment_order: typeof seg.segment_order === 'number' ? seg.segment_order : idx,
        start_ms: seg.start_ms,
        end_ms: seg.end_ms,
        content: seg.content.trim(),
      }));

      if (store.faults.failSegmentInsertInRpc) {
        return sendJson(res, 500, {
          code: '23514',
          message: 'Simulated insert constraint error (rolled back)',
        });
      }

      if (store.faults.failMeetingUpdateInRpc) {
        return sendJson(res, 500, {
          code: 'P0001',
          message: 'Simulated meeting update failure (rolled back)',
        });
      }

      const nextTs = new Date(Date.UTC(2026, 10, 29, 13, 0, clockTick++)).toISOString();
      const applyCommit = () => {
        store.transcripts.set(meeting.id, nextRows);
        meeting.transcription_status = 'completed';
        meeting.transcription_error = '';
        meeting.transcription_model = args.p_model;
        meeting.transcription_language = args.p_language || 'auto';
        meeting.transcript_text = args.p_transcript_text || '';
        meeting.transcribed_at = nextTs;
        if (args.p_duration_seconds > 0) {
          meeting.media_duration_seconds = Math.round(args.p_duration_seconds);
          meeting.duration_minutes = Math.max(1, Math.round(args.p_duration_seconds / 60));
        }
      };

      if (store.faults.commitBeforeAbortResponse) {
        // Simulates PostgreSQL committing right before HTTP client socket aborts
        applyCommit();
      }

      store.onRpcInFlight?.();

      if (store.rpcDelayMs > 0) {
        await new Promise((r) => setTimeout(r, store.rpcDelayMs));
      }

      if (res.destroyed || res.writableEnded || res.socket?.destroyed) {
        // HTTP client disconnected before server responded: rollback unless commitBeforeAbortResponse
        return;
      }

      if (!store.faults.commitBeforeAbortResponse) {
        applyCommit();
      }

      return sendJson(res, 200, {
        meeting_id: meeting.id,
        transcribed_at: nextTs,
        segment_count: nextRows.length,
      });
    });
  }

  if (req.method === 'POST' && p.startsWith('/storage/v1/object/sign/meeting-media/')) {
    return sendJson(res, 200, {
      signedURL: `/object/sign/meeting-media/${USER_ID}/${OWNED_MEETING_ID}/meeting.wav?token=ok`,
    });
  }

  return sendJson(res, 404, { message: `Unhandled mock route: ${req.method} ${p}` });
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const BASE_URL = `http://127.0.0.1:${port}`;

await esbuild.build({
  stdin: {
    contents: `
      export * from ${JSON.stringify(path.join(REPO_ROOT, 'src/services/transcriptionService.ts'))};
      export { getSupabaseClient } from ${JSON.stringify(path.join(REPO_ROOT, 'src/lib/supabase.ts'))};
    `,
    resolveDir: REPO_ROOT,
    loader: 'ts',
  },
  outfile: BUNDLE_PATH,
  bundle: true,
  format: 'esm',
  platform: 'browser',
  define: {
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(BASE_URL),
    'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('test-anon-key'),
    'import.meta.env.VITE_BACKEND_API_URL': JSON.stringify(BASE_URL),
    'import.meta.env.VITE_TRANSCRIPTION_MODE': JSON.stringify('browser'),
  },
  plugins: [
    {
      name: 'stub-whisper-worker',
      setup(build) {
        build.onResolve({ filter: /^@\// }, (args) => {
          const rel = args.path.slice(2);
          if (rel === 'lib/browserWhisper') {
            return { path: 'stub-whisper', namespace: 'stub' };
          }
          const base = path.join(REPO_ROOT, 'src', rel);
          for (const ext of ['.ts', '.tsx', '.js']) {
            if (fs.existsSync(base + ext)) return { path: base + ext };
          }
          return { path: base };
        });
        build.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
          contents: `
            export function disposeBrowserWhisperWorker() {}
            export async function transcribeMediaInBrowser(source, options = {}) {
              if (options.signal?.aborted) {
                throw new Error('Transcription canceled.');
              }
              return {
                model: options.model || 'tiny',
                language: 'en',
                transcript_text: globalThis.__mockWhisperText(),
                duration_seconds: 65,
                segments: globalThis.__mockWhisperSegments(),
                from_cache: true,
              };
            }
          `,
          loader: 'js',
        }));
      },
    },
  ],
});

globalThis.__mockWhisperSegments = () => mockWhisperSegments;
globalThis.__mockWhisperText = () => mockWhisperText;

const svc = await import(pathToFileURL(BUNDLE_PATH).href);
await svc.getSupabaseClient().auth.setSession({
  access_token: OWNER_TOKEN,
  refresh_token: 'mock-refresh',
});

test.after(() => {
  server.closeAllConnections?.();
  server.close();
  fs.rmSync(TEMP_DIR, { recursive: true, force: true });
});

test('1. Successful replacement of an existing transcript via single atomic RPC', async () => {
  seedMeetings();
  const res = await svc.startBrowserMeetingTranscription(OWNED_MEETING_ID, { model: 'base' });

  assert.equal(store.audit.rpcCalls, 1);
  assert.equal(store.audit.legacyTranscriptDeleteCalls, 0);
  assert.equal(store.audit.legacyTranscriptInsertCalls, 0);
  assert.equal(res.status, 'completed');
  assert.equal(res.model, 'base');
  assert.equal(res.segments.length, 5);
  assert.deepEqual(
    res.segments.map((s) => s.segment_order),
    [0, 1, 2, 3, 4]
  );
  assert.equal(store.transcripts.get(OWNED_MEETING_ID).length, 5);
  assert.notEqual(
    store.meetings.get(OWNED_MEETING_ID).transcribed_at,
    '2026-11-29T10:00:00.000Z'
  );
});

test('2. Failure during segment insertion leaves previous transcript and metadata intact', async () => {
  seedMeetings();
  store.faults.failSegmentInsertInRpc = true;

  await assert.rejects(
    () =>
      svc.persistCompletedBrowserTranscription({
        meetingId: OWNED_MEETING_ID,
        model: 'base',
        language: 'en',
        transcriptText: 'replacement text',
        durationSeconds: 120,
        segments: mockWhisperSegments,
      }),
    /saving transcript failed/i
  );

  // Previous transcript segments and meeting metadata stay completely intact
  const savedRows = store.transcripts.get(OWNED_MEETING_ID);
  assert.equal(savedRows.length, 2);
  assert.deepEqual(
    savedRows.map((r) => r.content),
    ['prior A', 'prior B']
  );
  const meeting = store.meetings.get(OWNED_MEETING_ID);
  assert.equal(meeting.transcription_status, 'completed');
  assert.equal(meeting.transcript_text, 'prior A prior B');
  assert.equal(meeting.transcription_model, 'tiny');
});

test('3. Failure during meeting update leaves previous transcript and metadata intact', async () => {
  seedMeetings();
  store.faults.failMeetingUpdateInRpc = true;

  await assert.rejects(
    () =>
      svc.persistCompletedBrowserTranscription({
        meetingId: OWNED_MEETING_ID,
        model: 'base',
        language: 'fr',
        transcriptText: 'should roll back completely',
        durationSeconds: 180,
        segments: mockWhisperSegments,
      }),
    /saving transcript failed/i
  );

  const savedRows = store.transcripts.get(OWNED_MEETING_ID);
  assert.equal(savedRows.length, 2);
  assert.equal(savedRows[0].content, 'prior A');
  const meeting = store.meetings.get(OWNED_MEETING_ID);
  assert.equal(meeting.transcription_status, 'completed');
  assert.equal(meeting.transcription_language, 'en');
  assert.equal(meeting.transcript_text, 'prior A prior B');
  assert.equal(meeting.transcribed_at, '2026-11-29T10:00:00.000Z');
});

test('4. Unauthorized meeting access is rejected without mutating other users data', async () => {
  seedMeetings();

  await assert.rejects(
    () =>
      svc.persistCompletedBrowserTranscription({
        meetingId: UNOWNED_MEETING_ID,
        model: 'tiny',
        language: 'en',
        transcriptText: 'hijack attempt',
        durationSeconds: 10,
        segments: mockWhisperSegments,
      }),
    /belongs to another account|access denied/i
  );

  assert.equal(store.transcripts.get(UNOWNED_MEETING_ID).length, 1);
  assert.equal(store.transcripts.get(UNOWNED_MEETING_ID)[0].content, 'confidential');
  assert.equal(store.meetings.get(UNOWNED_MEETING_ID).transcript_text, 'confidential');
});

test('5. Empty transcript handling clears old rows cleanly and completes with empty segments', async () => {
  seedMeetings();
  globalThis.__setMockWhisperOutput([], '');

  const res = await svc.startBrowserMeetingTranscription(OWNED_MEETING_ID, { model: 'tiny' });
  assert.equal(res.status, 'completed');
  assert.equal(res.segments.length, 0);
  assert.equal(res.transcript_text, '');
  assert.equal(store.transcripts.get(OWNED_MEETING_ID).length, 0);
  assert.equal(store.meetings.get(OWNED_MEETING_ID).transcription_status, 'completed');
});

test('6. Invalid segment data is rejected without mutating database state', async () => {
  seedMeetings();

  await assert.rejects(
    () =>
      svc.persistCompletedBrowserTranscription({
        meetingId: OWNED_MEETING_ID,
        model: 'tiny',
        language: 'en',
        transcriptText: 'invalid',
        durationSeconds: 10,
        segments: [
          {
            id: null,
            segment_order: 0,
            speaker_name: 'Speaker',
            speaker_role: 'Whisper Transcript',
            timestamp_label: '00:05',
            start_ms: 5000,
            end_ms: 1000, // invalid: end_ms < start_ms
            content: 'broken interval',
          },
        ],
      }),
    /Invalid transcript segment timestamps/i
  );

  await assert.rejects(
    () =>
      svc.persistCompletedBrowserTranscription({
        meetingId: OWNED_MEETING_ID,
        model: 'tiny',
        language: 'en',
        transcriptText: 'invalid negative',
        durationSeconds: 10,
        segments: [
          {
            id: null,
            segment_order: 0,
            speaker_name: 'Speaker',
            speaker_role: 'Whisper Transcript',
            timestamp_label: '00:00',
            start_ms: -50,
            end_ms: 1000,
            content: 'negative start',
          },
        ],
      }),
    /Invalid transcript segment timestamps/i
  );

  // Confirm RPC was never even invoked for rejected client segment payloads
  assert.equal(store.audit.rpcCalls, 0);
  assert.equal(store.transcripts.get(OWNED_MEETING_ID).length, 2);

  // Also verify direct invalid RPC payload rejection from database layer
  const { error: directRpcErr } = await svc.getSupabaseClient().rpc('replace_meeting_transcription', {
    p_meeting_id: OWNED_MEETING_ID,
    p_model: 'tiny',
    p_language: 'en',
    p_transcript_text: 'bad rpc payload',
    p_duration_seconds: 10,
    p_segments: [{ content: '', start_ms: 0, end_ms: 100 }],
  });
  assert.ok(directRpcErr);
  assert.match(directRpcErr.message, /Invalid transcript segment payload/i);
  assert.equal(store.transcripts.get(OWNED_MEETING_ID).length, 2);
});

test('7. Concurrent replacement requests reject duplicate UI runs and serialize RPC lock safely', async () => {
  seedMeetings();
  store.rpcDelayMs = 40;

  // Guard 1: concurrent startBrowserMeetingTranscription calls for same meeting
  const runA = svc.startBrowserMeetingTranscription(OWNED_MEETING_ID, { model: 'tiny' });
  await assert.rejects(
    () => svc.startBrowserMeetingTranscription(OWNED_MEETING_ID, { model: 'base' }),
    /already running/i
  );
  await runA;

  // Guard 2: concurrent persistCompletedBrowserTranscription RPCs serialize on meeting row lock
  const segSet1 = buildSegments('First', 3);
  const segSet2 = buildSegments('Second', 4);
  await Promise.all([
    svc.persistCompletedBrowserTranscription({
      meetingId: OWNED_MEETING_ID,
      model: 'tiny',
      language: 'en',
      transcriptText: 'first batch',
      durationSeconds: 20,
      segments: segSet1,
    }),
    svc.persistCompletedBrowserTranscription({
      meetingId: OWNED_MEETING_ID,
      model: 'base',
      language: 'en',
      transcriptText: 'second batch',
      durationSeconds: 30,
      segments: segSet2,
    }),
  ]);

  assert.equal(store.audit.maxConcurrentLocksObserved, 1);
  const finalRows = store.transcripts.get(OWNED_MEETING_ID);
  assert.equal(finalRows.length, 4);
  assert.ok(finalRows.every((r) => r.content.startsWith('Second segment')));
});

test('8. Cancellation before RPC submission skips RPC and keeps prior transcript intact', async () => {
  seedMeetings();
  const controller = new AbortController();
  controller.abort();

  await assert.rejects(
    () =>
      svc.persistCompletedBrowserTranscription({
        meetingId: OWNED_MEETING_ID,
        model: 'base',
        language: 'en',
        transcriptText: 'should not save',
        durationSeconds: 65,
        segments: mockWhisperSegments,
        signal: controller.signal,
      }),
    (err) => svc.isTranscriptionCancelledError(err)
  );

  assert.equal(store.audit.rpcCalls, 0);
  assert.equal(store.transcripts.get(OWNED_MEETING_ID).length, 2);
  assert.equal(store.meetings.get(OWNED_MEETING_ID).transcript_text, 'prior A prior B');
});

test('9a. Cancellation during in-flight RPC reconciles rolled-back outcome as cancelled and restores prior status', async () => {
  seedMeetings();
  store.rpcDelayMs = 80;
  store.faults.commitBeforeAbortResponse = false;

  const controller = new AbortController();
  store.onRpcInFlight = () => {
    setTimeout(() => controller.abort(), 15);
  };

  await assert.rejects(
    () =>
      svc.startBrowserMeetingTranscription(OWNED_MEETING_ID, {
        model: 'base',
        signal: controller.signal,
      }),
    (err) => svc.isTranscriptionCancelledError(err)
  );

  // Rolled-back RPC did not mutate transcripts; status restored to prior 'completed'
  assert.equal(store.audit.rpcCalls, 1);
  assert.equal(store.transcripts.get(OWNED_MEETING_ID).length, 2);
  assert.equal(store.meetings.get(OWNED_MEETING_ID).transcription_status, 'completed');
  assert.equal(store.meetings.get(OWNED_MEETING_ID).transcript_text, 'prior A prior B');
});

test('9b. Cancellation during in-flight RPC preserves committed outcome when PostgreSQL already committed', async () => {
  seedMeetings();
  store.rpcDelayMs = 80;
  store.faults.commitBeforeAbortResponse = true;

  const controller = new AbortController();
  store.onRpcInFlight = () => {
    setTimeout(() => controller.abort(), 15);
  };

  const res = await svc.startBrowserMeetingTranscription(OWNED_MEETING_ID, {
    model: 'base',
    signal: controller.signal,
  });

  // Never assumed rollback: refreshed authoritative DB state showing the committed RPC
  assert.equal(store.audit.rpcCalls, 1);
  assert.equal(controller.signal.aborted, true);
  assert.equal(res.status, 'completed');
  assert.equal(res.segments.length, 5);
  assert.equal(store.transcripts.get(OWNED_MEETING_ID).length, 5);
  assert.equal(store.meetings.get(OWNED_MEETING_ID).transcription_model, 'base');
});

test('10. Retry after an uncertain cancellation outcome recovers cleanly without duplicate segments', async () => {
  seedMeetings();
  store.rpcDelayMs = 80;
  store.faults.commitBeforeAbortResponse = false;
  store.faults.failRefreshAfterAbort = true;

  const controller = new AbortController();
  store.onRpcInFlight = () => {
    setTimeout(() => controller.abort(), 15);
  };

  await assert.rejects(
    () =>
      svc.startBrowserMeetingTranscription(OWNED_MEETING_ID, {
        model: 'base',
        signal: controller.signal,
      }),
    (err) => err instanceof svc.UncertainTranscriptionOutcomeError
  );

  // Server DB was NOT overwritten to 'failed' while outcome was uncertain
  assert.equal(store.meetings.get(OWNED_MEETING_ID).transcription_status, 'processing');
  assert.equal(store.transcripts.get(OWNED_MEETING_ID).length, 2);

  // Network recovers -> user retries cleanly -> no lock stuck, zero duplicates
  store.rpcDelayMs = 0;
  store.onRpcInFlight = null;
  store.faults.failRefreshAfterAbort = false;
  const retried = await svc.startBrowserMeetingTranscription(OWNED_MEETING_ID, { model: 'base' });

  assert.equal(retried.status, 'completed');
  assert.equal(retried.segments.length, 5);
  assert.equal(store.transcripts.get(OWNED_MEETING_ID).length, 5);
  assert.deepEqual(
    store.transcripts.get(OWNED_MEETING_ID).map((r) => r.segment_order),
    [0, 1, 2, 3, 4]
  );
});

test('11. Migration 006 fixes PostgreSQL special-form syntax and matches frontend RPC parameter contract', async () => {
  seedMeetings();
  await svc.startBrowserMeetingTranscription(OWNED_MEETING_ID, { model: 'tiny' });

  const sqlPath = path.join(
    REPO_ROOT,
    'supabase/migrations/006_fix_atomic_transcription_rpc.sql'
  );
  const sql = fs.readFileSync(sqlPath, 'utf8');
  const sqlCodeOnly = sql.replace(/--.*$/gm, '');

  // Must not qualify PostgreSQL syntactic special expressions with pg_catalog.
  assert.doesNotMatch(sqlCodeOnly, /\bpg_catalog\.(coalesce|nullif|greatest|least)\b/i);
  assert.match(sqlCodeOnly, /\bcoalesce\(/i);
  assert.match(sqlCodeOnly, /\bnullif\(/i);
  assert.match(sqlCodeOnly, /\bgreatest\(/i);

  // Security & signature preservation checks
  assert.match(sqlCodeOnly, /create or replace function public\.replace_meeting_transcription/i);
  assert.match(sqlCodeOnly, /\bsecurity invoker\b/i);
  assert.match(sqlCodeOnly, /\bset search_path = ''/i);
  assert.match(sqlCodeOnly, /\bfor update;/i);
  assert.match(sqlCodeOnly, /revoke all on function public\.replace_meeting_transcription[\s\S]*from public, anon;/i);
  assert.match(sqlCodeOnly, /grant execute on function public\.replace_meeting_transcription[\s\S]*to authenticated;/i);

  // Verify frontend RPC argument names and types match SQL signature
  const sentArgs = store.audit.lastRpcArgs;
  assert.ok(sentArgs, 'Expected RPC payload to be recorded');
  assert.deepEqual(Object.keys(sentArgs).sort(), [
    'p_duration_seconds',
    'p_language',
    'p_meeting_id',
    'p_model',
    'p_segments',
    'p_transcript_text',
  ]);
  assert.equal(typeof sentArgs.p_meeting_id, 'string');
  assert.equal(typeof sentArgs.p_model, 'string');
  assert.equal(typeof sentArgs.p_language, 'string');
  assert.equal(typeof sentArgs.p_transcript_text, 'string');
  assert.equal(typeof sentArgs.p_duration_seconds, 'number');
  assert.ok(Array.isArray(sentArgs.p_segments));
  for (const seg of sentArgs.p_segments) {
    assert.deepEqual(Object.keys(seg).sort(), [
      'content',
      'end_ms',
      'segment_order',
      'speaker_name',
      'speaker_role',
      'start_ms',
      'timestamp_label',
    ]);
  }
});
