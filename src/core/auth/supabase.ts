import { createClient } from '@supabase/supabase-js';

export const SUPABASE_STORAGE_KEY = 'daybook-auth';

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  {
    auth: {
      storageKey: SUPABASE_STORAGE_KEY,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false, // email codes only, no magic links
    },
  },
);
