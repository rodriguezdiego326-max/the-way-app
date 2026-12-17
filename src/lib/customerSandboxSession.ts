import {createClient} from '@supabase/supabase-js';

export const sandboxOrigin = 'https://axlfbhiedcrefyffmfvs.supabase.co';
export const publicKey = import.meta.env.VITE_CUSTOMER_SANDBOX_PUBLIC_KEY;
if (import.meta.env.MODE !== 'customer-sandbox' || import.meta.env.VITE_SUPABASE_URL !== sandboxOrigin ||
    typeof publicKey !== 'string' || !/^sb_publishable_[a-zA-Z0-9_-]{16,}$/.test(publicKey)) {
  throw Error('invalid_sandbox_configuration');
}
// Never share the installed app's keychain, push initialization, or persisted sessions.
export const supabase = createClient(sandboxOrigin, publicKey, {
  auth:{persistSession:false, detectSessionInUrl:false, autoRefreshToken:false, storageKey:'solapath_customer_sandbox_memory'},
  global:{fetch:async (input,init)=>{
    const target=new URL(input instanceof Request?input.url:String(input));
    if(target.origin!==sandboxOrigin || !target.pathname.startsWith('/auth/v1/')) throw Error('unexpected_auth_target');
    return fetch(input,{...init,redirect:'error'});
  }},
});
