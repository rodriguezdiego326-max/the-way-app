import type { Profile } from '@/lib/types';
import type { OnboardingData } from '@/components/Onboarding';

export function initialSetup(language:'en'|'es', existing:Profile|null):OnboardingData {
 return {
  app_language:language,display_name:existing?.display_name??'',life_stage:existing?.life_stage??'',season:existing?.season??'',
  preferred_translation:existing?.preferred_translation==='WEB'||existing?.preferred_translation==='RV1909'?existing.preferred_translation:language==='es'?'RV1909':'WEB',
  theological_depth:existing?.theological_depth??'simple',available_time_minutes:existing?.available_time_minutes??7,
  bible_familiarity:existing?.bible_familiarity??'',memory_enabled:existing?.memory_enabled??false,
 };
}
export function setupPayload(data:OnboardingData){
 const name=data.display_name.trim();
 if(!name||name.length>100)throw new Error('invalid_name');
 return {
  display_name:name,life_stage:data.life_stage||null,season:data.season||null,preferred_translation:data.preferred_translation,
  theological_depth:data.theological_depth,available_time_minutes:data.available_time_minutes,bible_familiarity:data.bible_familiarity||null,
  memory_enabled:data.memory_enabled,app_language:data.app_language,onboarding_completed:true,
 };
}
export class PendingProfileRemoval extends Error {
 constructor(){super('account_closure_pending');}
}
function pendingRemoval(e:unknown):boolean {
 return !!e && typeof e==='object' && 'code' in e && e.code==='PT409'
  && 'message' in e && e.message==='account closure pending';
}
type Result = {data:Profile|null;error:unknown};
type Adapter = {
 read:()=>PromiseLike<Result>;
 insert: (payload:ReturnType<typeof setupPayload>)=>PromiseLike<Result>;
 updateIncomplete: (payload:ReturnType<typeof setupPayload>)=>PromiseLike<Result>;
};
function verified(r:Result,userId:string):Profile|null {
 if(r.error)throw new Error('profile_not_confirmed');
 if(r.data && r.data.id!==userId)throw new Error('profile_identity_mismatch');
 return r.data;
}
// A completed profile is authoritative, even if an earlier save response was
// lost. No upsert or unconditional overwrite. A failed/zero-row write is
// followed by a read-only check; never auto-retry the write.
export async function finishSetup(adapter:Adapter,userId:string,data:OnboardingData,stillCurrent:()=>boolean):Promise<Profile>{
 const guard=()=>{if(!stillCurrent())throw new Error('account_changed');};
 guard();
 const current=verified(await adapter.read(),userId);guard();
 if(current?.onboarding_completed)return current;
 const payload=setupPayload(data);
 let saved:Profile|null=null;
 try {
  const r=await (current?adapter.updateIncomplete(payload):adapter.insert(payload));
  guard();
  if(pendingRemoval(r.error))throw new PendingProfileRemoval();
  if(!r.error)saved=verified(r,userId);
 }catch(error){
  guard();
  if(error instanceof PendingProfileRemoval||pendingRemoval(error))throw new PendingProfileRemoval();
 }
 if(saved?.onboarding_completed)return saved;
 const readback=verified(await adapter.read(),userId);guard();
 if(readback?.onboarding_completed)return readback;
 throw new Error('profile_not_confirmed');
}
