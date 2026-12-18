// Offline type check only. The actual edge runtime supplies these globals.
declare const Deno:{serve(fn:(request:Request)=>Response|Promise<Response>):unknown; env:{get(name:string):string|undefined}};
declare module "jsr:@supabase/functions-js/edge-runtime.d.ts";
