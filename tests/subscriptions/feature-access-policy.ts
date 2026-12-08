/**
 * ISOLATED policy candidate. Not connected to the current app or API.
 * Inputs must be assembled by a trusted server after authentication,
 * entitlement resolution, complimentary grant lookup, and resource-level
 * authorization. Never accept these inputs from a client.
 *
 * Plan mapping follows the existing MembershipScreen preview. Specific
 * usage quotas and shared-family seat verification are separate milestones.
 */
export type PurchaserPlan='free'|'personal_plus'|'family';
export type AccessContext={
  authenticated:boolean;
  resourceAuthorized:boolean;
  paidPlan:PurchaserPlan|null; // null means lookup unavailable, not free
  appOwner:boolean;
  complimentarySubscription:boolean;
  complimentaryTranslation:boolean;
  churchTranslationAuthorized:boolean; // independently verified church scope
};
export type Feature=
  'bible_reading'|'personal_prayer'|'manual_sermon_notes'|'church_participation'|
  'read_existing_data'|'export_own_data'|'delete_own_data'|
  'personalized_discipleship'|'ask_solapath_advanced'|'advanced_study'|'reach_advanced'|
  'family_shared_discipleship'|'family_catechism'|'family_child_profiles'|
  'live_translation_personal'|'live_translation_church';
export type Decision={allowed:true;basis:'free'|'paid'|'complimentary'|'owner'|'church'}|
  {allowed:false;reason:'sign_in_required'|'resource_forbidden'|'unknown_feature'|
    'access_unavailable'|'personal_plus_required'|'family_required'|'translation_access_required'};
const free=new Set<string>(['bible_reading','personal_prayer','manual_sermon_notes','church_participation',
 'read_existing_data','export_own_data','delete_own_data']);
const plus=new Set<string>(['personalized_discipleship','ask_solapath_advanced','advanced_study','reach_advanced']);
const family=new Set<string>(['family_shared_discipleship','family_catechism','family_child_profiles']);
const deny=(reason:Extract<Decision,{allowed:false}>['reason']):Decision=>({allowed:false,reason});
const allow=(basis:Extract<Decision,{allowed:true}>['basis']):Decision=>({allowed:true,basis});

export function evaluateFeatureAccess(feature:unknown,ctx:AccessContext):Decision{
  if(ctx.authenticated!==true)return deny('sign_in_required');
  // A membership never bypasses ownership, parent consent, pastoral roles,
  // church membership, or another resource's authorization checks.
  if(ctx.resourceAuthorized!==true)return deny('resource_forbidden');
  if(typeof feature!=='string'||(!free.has(feature)&&!plus.has(feature)&&!family.has(feature)&&
     feature!=='live_translation_personal'&&feature!=='live_translation_church'))return deny('unknown_feature');
  // Keep fundamental access, privacy rights and existing-data access intact.
  if(free.has(feature))return allow('free');
  if(ctx.appOwner===true)return allow('owner');
  if(feature==='live_translation_personal'){
    return ctx.complimentaryTranslation===true?allow('complimentary'):deny('translation_access_required');
  }
  if(feature==='live_translation_church'){
    return ctx.churchTranslationAuthorized===true?allow('church'):deny('translation_access_required');
  }
  if(plus.has(feature)&&ctx.complimentarySubscription===true)return allow('complimentary');
  // A generic personal subscription grant does not silently create a
  // family seat. The second adult needs a separately verified allocation.
  if(ctx.paidPlan!=='free'&&ctx.paidPlan!=='personal_plus'&&ctx.paidPlan!=='family')return deny('access_unavailable');
  if(ctx.paidPlan==='family'||(plus.has(feature)&&ctx.paidPlan==='personal_plus'))return allow('paid');
  return deny(family.has(feature)?'family_required':'personal_plus_required');
}
