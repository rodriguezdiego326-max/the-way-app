import {createClient} from 'npm:@supabase/supabase-js@2.57.4';
import {createAppleServerAdapter} from './apple-server-adapter.ts';
const url=Deno.env.get('SUPABASE_URL'),service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
if(!url||!service)throw Error('missing_server_configuration');
const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
export async function rpc(name:string,args:Record<string,unknown>={}){
 const {data,error}=await admin.rpc(name,args);
 if(error)throw Error('billing_storage_unavailable');
 return data;
}
export const enabled=async()=>Deno.env.get('SOLAPATH_PRODUCTION_BILLING_ENABLED')==='true'&&await rpc('billing_release_enabled')===true;
export const apple=()=>createAppleServerAdapter({environment:'Production',appAppleId:6803636196,issuerId:Deno.env.get('SOLAPATH_IAP_ISSUER_ID')??'',keyId:Deno.env.get('SOLAPATH_IAP_KEY_ID')??'',privateKey:Deno.env.get('SOLAPATH_IAP_PRIVATE_KEY')??''});
export const iso=(n:number)=>new Date(n).toISOString();
