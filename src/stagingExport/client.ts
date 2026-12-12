import { createClient } from '@supabase/supabase-js';
import config from 'virtual:staging-export-config';
import { createExportTransport, ORIGIN } from './transport';
const request = createExportTransport(config, globalThis.fetch.bind(globalThis));
// Defense in depth around the isolated bundle; no secondary fetch route.
globalThis.fetch = request;
export const supabase = createClient(ORIGIN, config.publishableKey, {
  global: { fetch: request },
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'solapath_export_memory_only' },
});
export { config };
