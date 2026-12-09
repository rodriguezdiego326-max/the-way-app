// Candidate only. Require independently configured environment identity and
// explicit release authorization before checking the database switch.
export type ReleaseEnvironment={billingEnabled:string|undefined;releaseApproved:string|undefined;projectUrl:string|undefined;expectedProjectUrl:string|undefined};
function hostedProjectOrigin(value:string|undefined):string|null{
 if(!value)return null;
 try{
  const u=new URL(value);
  if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash||u.pathname!=='/'||!/^([a-z0-9]{20})\.supabase\.co$/.test(u.hostname))return null;
  return u.origin;
 }catch{return null;}
}
export async function releaseEnabled(env:ReleaseEnvironment,readDbGate:()=>Promise<unknown>):Promise<boolean>{
 if(env.billingEnabled!=='true'||env.releaseApproved!=='true')return false;
 const actual=hostedProjectOrigin(env.projectUrl),expected=hostedProjectOrigin(env.expectedProjectUrl);
 if(!actual||!expected||actual!==expected)return false;
 try{return await readDbGate()===true}catch{return false;}
}
