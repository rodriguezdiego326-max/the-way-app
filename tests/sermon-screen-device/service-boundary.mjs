export const supabase=new Proxy({}, {get:(_,key)=>globalThis.__flow.api[key]});
