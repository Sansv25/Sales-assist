import { createClient } from '@supabase/supabase-js';
import { config, hasSupabaseConfig } from './config.js';

let supabase = null;

if (hasSupabaseConfig()) {
  supabase = createClient(config.supabaseUrl, config.supabaseServiceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  console.log('[db] Klien Supabase siap.');
} else {
  console.warn('[db] SUPABASE_URL atau SUPABASE_SERVICE_KEY belum diisi di .env.');
}

export function getSupabase() {
  if (!supabase) {
    const err = new Error('Konfigurasi Supabase belum diisi di file .env.');
    err.status = 503;
    throw err;
  }
  return supabase;
}

export { supabase };
