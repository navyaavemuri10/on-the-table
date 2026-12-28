import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** Null until the two env vars are set; the app falls back to the demo dinner. */
export const supabase = url && anonKey ? createClient(url, anonKey) : null;

/** Every phone gets an anonymous user, so row-level security knows who is who. No accounts. */
export async function ensureSignedIn() {
  if (!supabase) throw new Error('Supabase is not configured');
  const { data } = await supabase.auth.getSession();
  if (data.session) return data.session.user;
  const { data: signed, error } = await supabase.auth.signInAnonymously();
  if (error) throw error;
  return signed.user!;
}
