# SmartMeet AI

### A calm, privacy-first workspace for intelligent meeting management.

SmartMeet AI transforms meeting recordings into structured, searchable and actionable information using browser-based speech transcription and generative AI.

Upload audio or video recordings, generate timestamped transcripts, create structured executive briefs, preserve manually created action items, ask grounded questions with clickable transcript citations, and export polished Markdown or PDF reports.

**[Live Demo](https://smartmeet-ai-tau.vercel.app/)** · **[GitHub Repository](https://github.com/yaxnn/smartmeet-ai)**

---

## Features

### Authentication & Workspace

- **Secure Authentication:** Email/password authentication using Supabase Auth, session restoration, automatic profile creation and protected workspace routes.
- **Meeting Management:** Create, organize, edit and delete meetings through a centralized workspace.
- **Dashboard Search & Filters:** Deferred live search across meeting titles, categories, previews, notes, participants and action items.
- **Sorting & Status Tracking:** Five sorting options, category and status filters, pipeline indicators and loading skeletons.

### Private Media Management

- **Audio & Video Uploads:** Drag-and-drop and file-picker support for MP3, WAV, M4A, MP4 and MOV recordings, subject to browser decoding and media compatibility.
- **Private Supabase Storage:** Recordings are uploaded directly to the private `meeting-media` bucket.
- **Secure File Organization:** Storage paths follow `{user_id}/{meeting_id}/{filename}`.
- **Signed Playback:** Short-lived signed URLs provide controlled access to uploaded media.
- **Upload Progress:** Displays actual upload progress.
- **Configurable Upload Limits:** Controlled through `VITE_MAX_UPLOAD_MB`. The deployed configuration uses a 50 MB limit.

### Browser-Based Whisper.cpp Transcription

- **Client-Side Processing:** Whisper.cpp compiled to WebAssembly performs transcription directly in the browser.
- **Web Worker Execution:** Transcription runs in a background Web Worker to keep the main interface responsive.
- **Audio Processing:** Audio is decoded and resampled to 16 kHz mono before transcription.
- **Model Management:** Uses a quantized Tiny model by default, with an optional Base model.
- **Model Caching:** Downloaded models are cached in IndexedDB to reduce repeated downloads.
- **Progress & Cancellation:** Provides transcription progress, cancellation and retry workflows.
- **Timestamped Results:** Generates structured transcript segments with timing information.
- **Persistent Transcripts:** Saves transcript text and ordered segments in Supabase PostgreSQL.

### Gemini AI Executive Summaries

Uses Google Gemini 2.5 Flash through the `google-genai` Python SDK.

Generates structured meeting intelligence, including:

- Executive summary.
- Discussion highlights.
- Key decisions.
- AI-generated action items.
- Structured meeting brief previews.

**Manual Action Item Preservation:** Regenerating an AI summary replaces only AI-generated action items (`source = 'ai'`). Manually created action items (`source = 'manual'`) are preserved.

### Ask AI About This Meeting

A conversational question-answering interface grounded in the actual meeting records.

- Uses transcript segments, meeting metadata, notes, summaries and action items as context.
- Provides timestamp-based transcript citations.
- Allows users to click citations and jump to the corresponding transcript location.
- Highlights referenced transcript segments.
- Isolates untrusted meeting content from system instructions.
- Returns explicit not-found responses when information is unsupported.
- Displays partial-context warnings for very long transcripts.

### Exports & Reporting

- Download executive briefs as Markdown (`.md`).
- Download meeting briefs with full transcripts.
- Print or save meeting reports as PDF.
- Includes print-specific CSS to remove application navigation and produce readable reports.
- Applies safe Markdown escaping when generating exports.

### Interface & Performance

- Modern, responsive meeting workspace.
- Accessible toast notifications using `aria-live="polite"`.
- Confirmation dialogs for destructive actions.
- Open and completed action-item filters.
- Non-destructive meeting note editing.
- Lazy-loaded workspace routes and modals.
- Vite vendor chunking and on-demand transcript hydration to reduce unnecessary data loading.

---

## Architecture

SmartMeet AI uses a split architecture with browser-based transcription, a dedicated Python backend for AI operations and Supabase for authentication, storage and persistence.

```text
                     USER
                       |
                       v
              React + TypeScript
                  (Vercel)
                       |
          +------------+-------------+
          |                          |
          v                          v
    Supabase Services            FastAPI Backend
    -----------------              (Render)
    Authentication                  |
    PostgreSQL                      |
    Private Storage                  v
          |                     Google Gemini
          |                     2.5 Flash
          |                          |
          |                     Summaries
          |                     Ask AI
          |
          v
     Private Meeting Audio
          |
          v
     Signed Media URL
          |
          v
     Browser Web Worker
          |
          v
     Whisper.cpp WASM
          |
          v
     Timestamped Transcript
          |
          v
     Atomic Persistence
          |
          v
      Supabase PostgreSQL
```

### Application Workflow

1. A user authenticates through Supabase Auth.
2. The user creates a meeting and uploads a recording.
3. The recording is stored in the private Supabase Storage bucket.
4. The frontend obtains a signed URL and processes the recording using Whisper.cpp WebAssembly inside a browser Web Worker.
5. The transcript and timestamped segments are saved to Supabase through the authenticated persistence workflow.
6. The user requests an AI summary or asks a question about the meeting.
7. The frontend sends an authenticated request to FastAPI.
8. The backend validates the user's identity and meeting ownership, retrieves the relevant meeting context and communicates with Gemini.
9. The generated results are displayed and persisted in the workspace.

---

## Tech Stack

| Layer | Technologies |
|---|---|
| Frontend | React 18, TypeScript, Vite 5 |
| UI & Styling | Tailwind CSS 3, Radix UI, Framer Motion, Lucide Icons |
| Backend | Python 3.10+, FastAPI, Uvicorn |
| Validation & Configuration | Pydantic v2, pydantic-settings |
| Database | Supabase PostgreSQL |
| Authentication | Supabase Auth |
| Storage | Private Supabase Storage |
| Speech Processing | Whisper.cpp, WebAssembly, Web Workers |
| Audio Processing | Web Audio API, browser audio decoding |
| Generative AI | Google Gemini 2.5 Flash, `google-genai` |
| Backend SDK | `supabase-py` |
| Hosting | Vercel, Render |
| Version Control | Git, GitHub |

---

## Project Structure

```text
SmartMeet-AI/
├── src/
│   ├── components/
│   │   ├── auth/                 # Authentication components
│   │   ├── common/               # Shared UI and ambient backgrounds
│   │   ├── landing/              # Landing page sections
│   │   ├── layout/               # Application layout and navigation
│   │   ├── meetings/             # Dashboard cards and upload modal
│   │   ├── ui/                   # Reusable UI primitives
│   │   └── workspace/            # Transcript, summary and Ask AI panels
│   ├── contexts/                 # Authentication context
│   ├── lib/                      # Supabase, API, uploads, exports and utilities
│   ├── pages/                    # Landing, auth, dashboard and workspace
│   ├── services/                 # Meeting, storage, transcription and AI services
│   ├── styles/                   # Design tokens and global styles
│   └── types/                    # Domain and database types
│
├── backend/
│   ├── app/
│   │   ├── api/                  # Health, media, transcription, summary and QA
│   │   ├── core/                 # Configuration, logging and security
│   │   ├── schemas/              # Pydantic request and response models
│   │   ├── services/             # Supabase, media and Gemini services
│   │   └── main.py               # FastAPI application
│   ├── tests/                    # Backend automated tests
│   └── requirements.txt
│
├── supabase/
│   └── migrations/               # Database schema and RPC migrations
│
├── tests/                        # Frontend persistence tests
├── .env.example
├── package.json
└── vite.config.ts
```

---

## Prerequisites

1. Node.js 18+ and npm.
2. Python 3.10+.
3. A Supabase project.
4. A Google Gemini API key.
5. A modern browser supporting WebAssembly and the required audio decoding capabilities.

**Note:** The standard browser-transcription workflow does not require installing FFmpeg or a native Whisper.cpp binary. Those dependencies are relevant only when using the optional local native media/transcription workflow.

---

## Local Development

### 1. Clone the Repository

```bash
git clone https://github.com/yaxnn/smartmeet-ai.git
cd smartmeet-ai
```

### 2. Configure Supabase

Create a Supabase project and obtain:

- Project URL.
- Anon/public key.
- Service role key for backend use only.

Apply all SQL migrations in `supabase/migrations/` in numerical order using the Supabase SQL Editor.

The migrations establish the application schema, private storage policies, transcription and summary metadata, and atomic transcript persistence.

### 3. Configure the Frontend

Create `.env.local` in the project root:

```env
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-supabase-anon-key

VITE_BACKEND_API_URL=http://127.0.0.1:8000
VITE_TRANSCRIPTION_MODE=browser
VITE_MAX_UPLOAD_MB=50
```

Install dependencies and start the frontend:

```bash
npm install
npm run dev
```

The Vite development server normally runs at:

```text
http://localhost:5173
```

### 4. Configure the Backend

Create `backend/.env` using `backend/.env.example` as a reference.

Create and activate a Python virtual environment:

```powershell
cd backend

python -m venv .venv

.venv\Scripts\Activate.ps1

pip install -r requirements.txt
```

Configure the backend environment:

```env
SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_ANON_KEY=your-supabase-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-supabase-service-role-key

SUPABASE_MEDIA_BUCKET=meeting-media

HOST=127.0.0.1
PORT=8000

CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173

TRANSCRIPTION_MODE=browser

GEMINI_API_KEY=your-gemini-api-key
GEMINI_MODEL=gemini-2.5-flash
GEMINI_TIMEOUT_SECONDS=60
```

Start FastAPI from the `backend/` directory:

```bash
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

The backend will be available at:

```text
http://127.0.0.1:8000
```

---

## Backend API

Protected API endpoints require:

```http
Authorization: Bearer <supabase_access_token>
```

The backend verifies the Supabase access token and validates meeting ownership before processing protected meeting operations.

| Method | Endpoint | Description |
|---|---|---|
| GET | `/health` | Backend health and service configuration status |
| POST | `/api/v1/media/process/{meeting_id}` | Media processing workflow |
| POST | `/api/v1/transcriptions/{meeting_id}` | Transcription workflow |
| GET | `/api/v1/transcriptions/{meeting_id}` | Retrieve transcription status and results |
| POST | `/api/v1/summaries/{meeting_id}` | Generate an AI meeting summary |
| GET | `/api/v1/summaries/{meeting_id}` | Retrieve saved summary and action items |
| POST | `/api/v1/qa/{meeting_id}` | Ask a question about a meeting |

The deployed browser-transcription workflow performs Whisper.cpp processing on the client. The backend supports the configured transcription mode and handles the protected application workflows.

---

## Database & Persistence

Supabase PostgreSQL is used for persistent application data.

Core entities include:

- `profiles`
- `meetings`
- `transcripts`
- `summaries`
- `action_items`

Database migrations cover:

- Initial schema, triggers and RLS policies.
- Private meeting-media storage and access policies.
- Transcription status and transcript metadata.
- Summary status and manual/AI action-item source tracking.
- Atomic transcript persistence RPC.
- PostgreSQL special-form correction for the transcript persistence function.

### Atomic Transcript Persistence

The `replace_meeting_transcription` PostgreSQL RPC provides a transactional transcript replacement workflow.

It:

1. Validates the authenticated user.
2. Verifies meeting ownership.
3. Acquires a row lock on the meeting.
4. Validates transcript segment data.
5. Replaces transcript segments.
6. Updates meeting transcription metadata.
7. Returns the saved segment count and transcription timestamp.

The function uses `SECURITY INVOKER`, an empty `search_path`, and authenticated-user execution permissions.

This prevents partial transcript replacement when a database operation fails.

---

## Security

Security is an important part of SmartMeet AI's architecture.

- **Authentication:** Supabase Auth manages user identity and sessions.
- **JWT Verification:** Protected FastAPI endpoints verify Supabase access tokens.
- **Row Level Security:** Database policies restrict access to authenticated users' own records.
- **Meeting Ownership:** Backend services validate meeting ownership before accessing protected meeting data.
- **Private Storage:** Uploaded recordings are stored in a non-public Supabase Storage bucket.
- **Storage Path Validation:** Enforces user and meeting-specific paths and rejects path traversal.
- **Credential Isolation:** Gemini API and Supabase service-role credentials remain on the backend.
- **Atomic Database Operations:** Transcript persistence uses a transaction-based PostgreSQL RPC.
- **AI Context Isolation:** Ask AI treats meeting content as untrusted input and grounds responses in available meeting records.
- **Citation Validation:** Generated citations are checked against actual transcript timestamps.

Never commit `.env` files, API keys or service-role credentials.

---

## Testing & Verification

### Frontend

```bash
npm run typecheck
npm run build
npm test
```

### Backend

```powershell
backend\.venv\Scripts\python.exe -m pytest backend\tests -v
```

Latest recorded verification:

| Check | Result |
|---|---|
| Frontend TypeScript check | Passed |
| Production frontend build | Passed |
| Transcription persistence tests | 12 passed |
| Backend automated tests | 29 passed |

The automated persistence tests include a mocked PostgREST workflow and SQL contract checks. They should not be interpreted as a live PostgreSQL integration test.

---

## Deployment

SmartMeet AI is deployed using a split frontend/backend architecture.

| Service | Responsibility |
|---|---|
| Vercel Hobby | React frontend |
| Render Free | FastAPI backend |
| Supabase Free | Authentication, PostgreSQL and private media storage |
| Google Gemini API | AI summaries and conversational Q&A |

### Production Architecture

- Frontend: Vercel.
- Backend: Render using native Python deployment.
- Database: Supabase PostgreSQL.
- Authentication: Supabase Auth.
- Media storage: Private Supabase Storage.
- Transcription: Browser-based Whisper.cpp WebAssembly.
- AI: Google Gemini 2.5 Flash.

The browser-based transcription architecture avoids the need to maintain a dedicated Whisper model and transcription binary on the Render deployment.

**Deployment considerations:** Free-tier hosting can introduce backend cold starts, resource limitations, API quotas and storage constraints. Initial Whisper model downloads and client-device capabilities can also affect transcription performance.

---

## Future Improvements

- Improved long-recording transcription performance.
- More advanced speaker identification.
- Additional export formats.
- Meeting collaboration and sharing.
- Advanced transcript search and analytics.
- More granular AI context controls.

---

## Author

**Muhammed Yaseen**

- Portfolio: https://yaxnn.vercel.app/
- GitHub: https://github.com/yaxnn
- LinkedIn: https://www.linkedin.com/in/muhammed-yaseen-a7675524b/

---

*SmartMeet AI — turning conversations into structured knowledge and actionable insights.*