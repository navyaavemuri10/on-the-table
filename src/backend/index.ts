import { supabase } from '../lib/supabase';
import { localBackend } from './localBackend';
import { supabaseBackend } from './supabaseBackend';
import type { Backend } from './types';

/** Live when the Supabase env vars are set, demo mode (this browser only) otherwise. */
export const backend: Backend = supabase ? supabaseBackend() : localBackend();
export type { Backend, TablePreview } from './types';
