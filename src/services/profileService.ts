import type { User } from '@supabase/supabase-js';
import { getSupabaseClient } from '@/lib/supabase';
import type { ProfileRow } from '@/types/database';

export async function fetchOwnProfile(userId: string): Promise<ProfileRow | null> {
  const client = getSupabaseClient();
  const { data, error } = await client
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  return data;
}

export async function ensureOwnProfile(user: User): Promise<ProfileRow> {
  const client = getSupabaseClient();
  const existing = await fetchOwnProfile(user.id);
  if (existing) {
    return existing;
  }

  const fullName =
    typeof user.user_metadata?.full_name === 'string'
      ? user.user_metadata.full_name
      : '';

  const { data, error } = await client
    .from('profiles')
    .upsert(
      {
        id: user.id,
        email: user.email ?? '',
        full_name: fullName,
      },
      { onConflict: 'id' }
    )
    .select('*')
    .single();

  if (error) {
    throw new Error(error.message);
  }

  return data;
}
