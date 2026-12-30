import { createClient } from '@supabase/supabase-js';
import { secureStorageAdapter } from '@/lib/secureStorage';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

const test11 = import.meta.env.VITE_TEST11_SYNTHETIC === '1';
const isolatedUrl = 'https://fhvagufynjjkkrdmytef.supabase.co';
if (test11 !== (supabaseUrl === isolatedUrl) || (test11 && !supabaseAnonKey?.startsWith('sb_publishable_'))) {
  throw new Error('Inconsistent Test 11 client configuration');
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    ...(test11 ? {storageKey:'sb-r8-synthetic-auth-token'} : {}),
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
    storage: secureStorageAdapter,
  },
});
