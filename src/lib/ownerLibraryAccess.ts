// Presentation gate only. Shared theological data remains available to the
// existing authorized retrieval paths. Never derive roles from user metadata.
export type LibraryScope = 'explore' | 'search';
export type LibraryAccess = 'checking' | 'allowed' | 'denied';
export type LibraryCheck = { userId: string; scope: LibraryScope; allowed: boolean };
export function libraryAccess(userId:string|null,scope:LibraryScope|null,check:LibraryCheck|null):LibraryAccess {
 if(!userId||!scope)return 'denied';
 if(!check||check.userId!==userId||check.scope!==scope)return 'checking';
 return check.allowed?'allowed':'denied';
}
export async function checkOwnerLibrary(userId:string,getIdentity:()=>Promise<string|null>,getRole:()=>Promise<unknown>):Promise<boolean>{
 try{
  if(await getIdentity()!==userId)return false;
  const role=await getRole();
  if(role!=='APP_OWNER')return false;
  return await getIdentity()===userId;
 }catch{return false;}
}
