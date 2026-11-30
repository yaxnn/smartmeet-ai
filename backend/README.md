# SmartMeet AI — Backend Media & Whisper.cpp API (Phase 3.3 + Phase 4)

FastAPI service that verifies Supabase user authentication and meeting ownership, retrieves private uploaded media from `meeting-media`, extracts/converts audio to Whisper.cpp-ready WAV (`mono`, `16 kHz`, `pcm_s16le`) with FFmpeg, runs local Whisper.cpp transcription, stores timestamped segments in `public.transcripts`, and cleans up all temporary files.

## Prerequisites

1. **Python 3.10+**
2. **FFmpeg & FFprobe** installed and configured in `backend/.env`
3. **Whisper.cpp CLI (`whisper-cli.exe`)** and a GGML model file (default multilingual `ggml-base.bin`)

### Installing FFmpeg on Windows

- **winget**: `winget install --id Gyan.FFmpeg -e`
- **Chocolatey**: `choco install ffmpeg -y`

### Installing Whisper.cpp & Multilingual Base Model on Windows

1. Download the latest prebuilt Windows release (`whisper-bin-x64.zip`) from the official `ggml-org/whisper.cpp` GitHub releases and extract it (for example to `C:\whisper.cpp`).
2. Download the multilingual `base` model (`ggml-base.bin`):
   ```powershell
   mkdir backend\models -Force
   curl -L https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin -o backend\models\ggml-base.bin
   ```
   You can also place `ggml-tiny.bin`, `ggml-small.bin`, `ggml-medium.bin`, etc., in `backend\models\` and switch `WHISPER_MODEL` or pass `{ "model": "small" }` per request.
3. Set `WHISPER_CPP_PATH=C:/whisper.cpp/whisper-cli.exe` (or leave as `whisper-cli` if on `PATH`) in `backend/.env`.

## Setup & Run

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
copy .env.example .env
```

Edit `backend/.env` with your `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `FFMPEG_PATH`, `FFPROBE_PATH`, and `WHISPER_CPP_PATH`. Never expose `SUPABASE_SERVICE_ROLE_KEY` in frontend `.env` files.

Start the FastAPI server:
```powershell
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

## Endpoints

- `GET /health` — Reports server status, Supabase config status, FFmpeg/FFprobe availability, and Whisper.cpp binary + model readiness.
- `POST /api/v1/media/process/{meeting_id}` — Phase 3.3 media inspection + 16 kHz mono WAV normalization check.
- `POST /api/v1/transcriptions/{meeting_id}` — Requires `Authorization: Bearer <supabase_access_token>`. Verifies meeting ownership, normalizes audio via FFmpeg, runs Whisper.cpp, stores timestamped segments in `public.transcripts`, updates `meetings.transcription_status`, and cleans temp files.
- `GET /api/v1/transcriptions/{meeting_id}` — Requires `Authorization: Bearer <supabase_access_token>`. Returns current `transcription_status` (`pending`, `processing`, `completed`, `failed`), `transcript_text`, and ordered segments.

## Running Tests

```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest -v
```
