// Isolated release access adapter. Resource authorization is evaluated
// independently by the endpoint; never trust flags from client request JSON.
import {evaluateFeatureAccess,type AccessContext,type Feature} from './feature-access-policy';
type Plan=AccessContext['paidPlan'];
type Deps={
 resolvePurchaser:(account:string)=>Promise<Plan>;
 resolveSharedFamily:(account:string)=>Promise<string|null>;
 resolveComplimentary:(account:string,scope:'subscription'|'translation')=>Promise<boolean>;
 isOwner:(account:string)=>Promise<boolean>;
 authorizeResource:(account:string,feature:Feature,resource:string|null)=>Promise<boolean>;
 authorizeChurchTranslation:(account:string,resource:string|null)=>Promise<boolean>;
};
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const familyFeatures=new Set(['family_shared_discipleship','family_catechism','family_child_profiles']);
const plusFeatures=new Set(['personalized_discipleship','ask_solapath_advanced','advanced_study','reach_advanced']);
export async function authorizeSubscriptionFeature(account:string|null,feature:Feature,resource:string|null,deps:Deps){
 const base:AccessContext={authenticated:uuid(account),resourceAuthorized:false,paidPlan:null,appOwner:false,complimentarySubscription:false,complimentaryTranslation:false,churchTranslationAuthorized:false};
 if(!uuid(account))return evaluateFeatureAccess(feature,base);
 try{
  base.resourceAuthorized=await deps.authorizeResource(account,feature,resource)===true;
  // Free access and independent resource authorization are not dependent on
  // a billing lookup. Do not fetch paid grants for free routes.
  const free=evaluateFeatureAccess(feature,base);
  if(free.allowed||!base.resourceAuthorized||free.reason==='unknown_feature')return free;
  base.appOwner=await deps.isOwner(account)===true;
  if(base.appOwner)return evaluateFeatureAccess(feature,base);
  if(feature==='live_translation_personal')base.complimentaryTranslation=await deps.resolveComplimentary(account,'translation')===true;
  else if(feature==='live_translation_church')base.churchTranslationAuthorized=await deps.authorizeChurchTranslation(account,resource)===true;
  else{
   base.paidPlan=await deps.resolvePurchaser(account);
   if(plusFeatures.has(feature))base.complimentarySubscription=await deps.resolveComplimentary(account,'subscription')===true;
   if(base.paidPlan!=='family'&&(familyFeatures.has(feature)||plusFeatures.has(feature))){
    const family=await deps.resolveSharedFamily(account);
    if(uuid(family)){
     // Seat provides Personal Plus to the second adult as advertised;
     // family-specific access only within the verified shared household.
     if(plusFeatures.has(feature))base.paidPlan='personal_plus';
     else if(family===resource)base.paidPlan='family';
    }
   }
  }
  return evaluateFeatureAccess(feature,base);
 }catch{return {allowed:false,reason:'access_unavailable'} as const}
}
