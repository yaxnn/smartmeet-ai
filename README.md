# SmartMeet AI

Calm, privacy-first meeting intelligence workspace built with **React + Vite + TypeScript**, **FastAPI**, **Supabase** (Auth, PostgreSQL with Row Level Security, and Private Storage), **Whisper.cpp**, and **Google Gemini (`google-genai`)**.

Upload audio or video recordings, generate timestamped local transcriptions, synthesize structured executive briefs while preserving manual action items, ask grounded questions with clickable transcript citations, and export polished Markdown or PDF reports.

---

## Features

- **Authentication & Route Protection:** Email/password authentication via Supabase Auth with automatic profile creation, session restoration, and user-isolated workspace routes.
- **Private Media Upload & Signed Playback:** Supports drag-and-drop and file picking for **MP3**, **WAV**, **M4A**, **MP4**, and **MOV** recordings (configurable client limit via `VITE_MAX_UPLOAD_MB`, default `250 MB`). Media uploads directly to the private `meeting-media` Supabase Storage bucket under `{user_id}/{meeting_id}/{filename}` with genuine upload progress and short-lived signed URL playback.
- **Local Whisper.cpp Speech-to-Text:** FastAPI downloads private media ephemerally, normalizes audio via **FFmpeg** (`mono`, `16 kHz`, PCM 16-bit WAV), runs local **Whisper.cpp** (`base` multilingual default, configurable per request: `tiny`, `base`, `small`, `medium`), persists ordered segments to `public.transcripts`, and cleans up all temporary files.
- **Gemini AI Executive Summaries & Action Items:** Generates structured `preview_text`, `executive_summary` points, `key_decisions`, and AI-extracted `action_items` (`source = 'ai'`) using `gemini-2.5-flash` (configurable). Regenerating a summary upserts `public.summaries` and replaces only AI-generated items—**manual action items (`source = 'manual'`) are always preserved**.
- **Ask AI about this Meeting:** Session-scoped, strictly grounded Q&A using the meeting's actual transcript segments, metadata, notes, summary, and action items. Includes verified timestamp citations (clickable to jump and highlight inside the Transcript tab), untrusted-input isolation, explicit "not found" responses when unsupported, and transparent partial-context warnings for very long transcripts.
- **Dashboard Search, Filters & Sorting:** Live deferred search (`useDeferredValue`) across titles, categories, previews, notes, participants, and action-item tasks; status and category filters; 5 sort orders (`Newest`, `Oldest`, `Longest duration`, `Most open action items`, `Title A–Z`); pipeline status indicators on cards; and loading skeletons.
- **Workspace Polish, Toasts & Confirmations:** Lightweight `ToastProvider` (`aria-live="polite"`), accessible `ConfirmDialog` safeguards before deleting action items/meetings or regenerating completed AI summaries, `All / Open / Completed` action-item filtering, and non-destructive meeting note editing.
- **Exports & Print-to-PDF:**
  - **Download Brief (`.md`)** or **Download Brief + Transcript (`.md`)** generated cleanly from persisted meeting records with safe Markdown escaping.
  - **Print / Save as PDF** (`window.print()`) backed by `@media print` stylesheets that hide app chrome and output a complete, readable report.
- **Performance Optimization:** On-demand Workspace transcript hydration (dashboard queries omit full transcript rows) and route/modal `React.lazy` splitting with Vite vendor chunking.

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| **Frontend** | React 18, TypeScript, Vite 5, Tailwind CSS 3, Radix UI (`Dialog`, `Tabs`), Framer Motion, Lucide Icons |
| **Backend** | Python 3.10+, FastAPI, Uvicorn, Pydantic v2 / `pydantic-settings`, `supabase-py`, `google-genai` |
| **Database & Storage** | Supabase PostgreSQL (RLS enabled on all tables), Supabase Auth, Private Supabase Storage (`meeting-media`) |
| **Media & Speech AI** | FFmpeg, FFprobe, Whisper.cpp CLI (`whisper-cli`) |
| **LLM Intelligence** | Google Gemini (`gemini-2.5-flash` via `google-genai` SDK) |

---

## Project Structure

```text
SmartMeet-AI/
├── src/
│   ├── components/
│   │   ├── auth/                 # Auth layout wrapper
│   │   ├── common/               # AmbientBackdrop, BrandLogo
│   │   ├── landing/              # Landing page sections
│   │   ├── layout/               # AppLayout, AppSidebar, AppTopBar
│   │   ├── meetings/             # Dashboard cards, StatsGrid, UploadMeetingModal
│   │   ├── ui/                   # Reusable primitives (Button, Card, Modal, ConfirmDialog, Toast, Tabs, Input, Badge)
│   │   └── workspace/            # AudioPlayerPlaceholder, SummaryPlaceholder, TranscriptPlaceholder, AskAiPanel
│   ├── contexts/                 # AuthContext
│   ├── lib/                      # supabase, backendApi, mediaUpload, exportMeeting, router, utils
│   ├── pages/                    # LandingPage, LoginPage, SignupPage, DashboardPage, WorkspacePage
│   ├── services/                 # meetingsService, storageService, transcriptionService, summaryService, qaService, profileService
│   ├── styles/tokens.css         # CSS design tokens
│   └── types/                    # TypeScript domain & Supabase database types
├── backend/
│   ├── app/
│   │   ├── api/                  # routes_health, routes_media, routes_transcriptions, routes_summaries, routes_qa
│   │   ├── core/                 # config (Settings), logging, security (Supabase Bearer verification)
│   │   ├── schemas/              # media, summary, qa Pydantic models
│   │   ├── services/             # supabase_service, media_processor, whisper_service, gemini_service
│   │   └── main.py               # FastAPI app + CORS setup
│   ├── tests/                    # pytest suite
│   ├── requirements.txt
│   └── .env.example
├── supabase/
│   └── migrations/
│       ├── 001_initial_schema.sql
│       ├── 002_storage_meeting_media.sql
│       ├── 003_transcription_status.sql
│       └── 004_summary_status.sql
├── .env.example
├── package.json
└── vite.config.ts
```

---

## Prerequisites

1. **Node.js 18+** and `npm`
2. **Python 3.10+**
3. **Supabase Project** (URL, anon key, and service-role key for backend)
4. **Google Gemini API Key** (kept strictly in `backend/.env`)
5. **FFmpeg & FFprobe** installed locally
6. **Whisper.cpp CLI (`whisper-cli`)** and a GGML model file (default: `ggml-base.bin`)

### Installing FFmpeg & Whisper.cpp (Windows Example)

**FFmpeg:**
```powershell
winget install --id Gyan.FFmpeg -e
# or
choco install ffmpeg -y
```

**Whisper.cpp & Multilingual Base Model:**
1. Download the prebuilt Windows binary (`whisper-bin-x64.zip`) from the official [`ggml-org/whisper.cpp`](https://github.com/ggml-org/whisper.cpp/releases) releases and extract it (for example to `C:\whisper.cpp`).
2. Download the default multilingual `base` model (`ggml-base.bin`):
   ```powershell
   mkdir backend\models -Force
   curl -L https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin -o backend\models\ggml-base.bin
   ```
   *(Optional: place `ggml-tiny.bin`, `ggml-small.bin`, or `ggml-medium.bin` in `backend\models\` as well.)*

---

## Setup & Local Development

### 1. Apply Supabase Migrations

Run the SQL files inside `supabase/migrations/` in order in the **Supabase SQL Editor**:

1. [`001_initial_schema.sql`](supabase/migrations/001_initial_schema.sql) — Creates `profiles`, `meetings`, `transcripts`, `summaries`, `action_items`, triggers, and Row Level Security policies.
2. [`002_storage_meeting_media.sql`](supabase/migrations/002_storage_meeting_media.sql) — Adds media metadata columns to `meetings`, creates private bucket `meeting-media` (`public = false`), and configures Storage RLS policies.
3. [`003_transcription_status.sql`](supabase/migrations/003_transcription_status.sql) — Adds Whisper transcription tracking columns and `transcript_text` to `meetings`.
4. [`004_summary_status.sql`](supabase/migrations/004_summary_status.sql) — Adds Gemini summary tracking columns to `meetings` and `source` (`'manual' | 'ai'`) to `action_items`.

### 2. Configure & Run the Frontend

Create `.env.local` in the project root from `.env.example`:

```env
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-supabase-anon-key
VITE_MAX_UPLOAD_MB=250
VITE_BACKEND_API_URL=http://127.0.0.1:8000
```

Install dependencies and start Vite:

```powershell
npm install
npm run dev
```

Frontend dev server runs at `http://localhost:5173`.

### 3. Configure & Run the Backend

Create and populate `backend/.env` from `backend/.env.example`:

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
copy .env.example .env
```

Update `backend/.env` with your credentials and binary paths:

```env
SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_ANON_KEY=your-supabase-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-supabase-service-role-key
SUPABASE_MEDIA_BUCKET=meeting-media

HOST=127.0.0.1
PORT=8000
CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173

FFMPEG_PATH=ffmpeg
FFPROBE_PATH=ffprobe

WHISPER_CPP_PATH=whisper-cli
WHISPER_MODELS_DIR=./models
WHISPER_MODEL=base
WHISPER_LANGUAGE=auto
WHISPER_THREADS=4

GEMINI_API_KEY=your-gemini-api-key
GEMINI_MODEL=gemini-2.5-flash
GEMINI_TIMEOUT_SECONDS=60
```

Start the FastAPI server from `backend/`:

```powershell
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

---

## Backend API Endpoints

All routes except `GET /health` require `Authorization: Bearer <supabase_access_token>` and verify that the authenticated user owns the target `meeting_id`.

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/health` | Returns backend readiness for Supabase config, FFmpeg/FFprobe binaries, Whisper.cpp model/binary, and whether `GEMINI_API_KEY` is configured (never exposes secrets). |
| `POST` | `/api/v1/media/process/{meeting_id}` | Validates ownership, downloads private media temporarily, inspects stream info via FFprobe, and verifies 16 kHz mono WAV normalization. |
| `POST` | `/api/v1/transcriptions/{meeting_id}` | Runs FFmpeg audio extraction + Whisper.cpp transcription (`{ "model": "base" }`) and saves structured timestamped segments to `public.transcripts`. |
| `GET` | `/api/v1/transcriptions/{meeting_id}` | Retrieves persisted transcription status, full text, and ordered segments. |
| `POST` | `/api/v1/summaries/{meeting_id}` | Generates executive summary, discussion points, key decisions, and AI action items via Gemini while preserving manual action items. |
| `GET` | `/api/v1/summaries/{meeting_id}` | Retrieves persisted summary and action items for the meeting. |
| `POST` | `/api/v1/qa/{meeting_id}` | Answers a question strictly grounded in the meeting's transcript segments and saved records, returning verified timestamp citations and truncation notices when applicable. |

---

## Verification Commands

**Frontend TypeScript check & production build:**
```powershell
npm run typecheck
npm run build
```

**Backend test suite (`pytest`):**
```powershell
backend\.venv\Scripts\python.exe -m pytest backend\tests -v
```

---

## Security Notes

- **Row Level Security:** All application tables (`profiles`, `meetings`, `transcripts`, `summaries`, `action_items`) enforce Supabase RLS policies scoped to the authenticated user.
- **Private Media Bucket:** `meeting-media` is private (`public = false`); storage policies and backend validators enforce `{user_id}/{meeting_id}/{filename}` paths and prevent path traversal.
- **Credential Isolation:** `GEMINI_API_KEY` and `SUPABASE_SERVICE_ROLE_KEY` must exist **only** in `backend/.env` and never in `.env.local`, `src/`, or client bundles. Gemini SDK errors are sanitized server-side before logging or returning responses.
- **Prompt Injection & Context Boundaries:** Ask AI wraps meeting transcripts, saved records, session history, and user questions as untrusted data delimited from `system_instruction`, enforces input length caps, filters citations against real transcript timestamps, and reports partial context explicitly on very long recordings.
