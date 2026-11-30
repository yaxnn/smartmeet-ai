import { getSupabaseClient } from '@/lib/supabase';

export function getBackendBaseUrl(): string {
  const configured = import.meta.env.VITE_BACKEND_API_URL?.trim();
  return (configured || 'http://127.0.0.1:8000').replace(/\/+$/, '');
}

export async function getAuthenticatedBearerToken(): Promise<string> {
  const client = getSupabaseClient();
  let {
    data: { session },
    error,
  } = await client.auth.getSession();

  if (session?.expires_at && session.expires_at * 1000 - Date.now() < 60_000) {
    const refreshed = await client.auth.refreshSession();
    if (!refreshed.error && refreshed.data.session) {
      session = refreshed.data.session;
    }
  }

  if (error || !session?.access_token) {
    throw new Error('Your session has expired. Please sign in again.');
  }
  return session.access_token;
}

export async function parseBackendError(res: Response): Promise<string> {
  if (res.status === 401) {
    return 'Your session has expired or is invalid. Please sign in again.';
  }
  try {
    const body = (await res.json()) as { detail?: string; message?: string };
    return body.detail || body.message || `Request failed (HTTP ${res.status}).`;
  } catch {
    return `Request failed (HTTP ${res.status}).`;
  }
}
