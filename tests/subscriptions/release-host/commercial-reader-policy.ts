// Commercial reader candidate: no implied license from a translation name.
// Only explicitly cleared editions may be enabled. Empty clearance denies all.
export type Clearance={code:string;providerCode:string;providerEdition:string;commercial:boolean;territories:readonly string[]};
const safe=/^[a-z0-9-]{1,24}$/;
export function resolveCommercialTranslation(raw:unknown,territory:unknown,clearances:readonly Clearance[]):Clearance|null{
 if(typeof raw!=='string'||typeof territory!=='string'||!/^[A-Z]{2}$/.test(territory))return null;
 if(!/^[A-Za-z0-9-]{1,24}$/.test(raw)||!Array.isArray(clearances))return null;
 const code=raw.toUpperCase();
 const matches=clearances.filter(c=>c?.code===code&&c.commercial===true&&Array.isArray(c.territories)&&
  c.territories.every((region:unknown)=>typeof region==='string'&&/^[A-Z]{2}$/.test(region))&&c.territories.includes(territory));
 if(matches.length!==1)return null;
 const c=matches[0];
 if(typeof c.providerCode!=='string'||!safe.test(c.providerCode)||typeof c.providerEdition!=='string'||!c.providerEdition.trim())return null;
 return c;
}
export function buildCommercialChapterUrl(book:unknown,chapter:unknown,clearance:Clearance):URL|null{
 if(typeof book!=='string'||! /^[1-3]? ?[A-Za-z]+(?: [A-Za-z]+){0,4}$/.test(book)||book.length>60||
    typeof chapter!=='string'||! /^[1-9][0-9]{0,2}$/.test(chapter)||Number(chapter)>150||clearance?.commercial!==true||typeof clearance.providerCode!=='string'||!safe.test(clearance.providerCode))return null;
 const url=new URL('https://bible-api.com/'+encodeURIComponent(book+' '+chapter));
 url.searchParams.set('translation',clearance.providerCode);
 return url;
}
// Never use user-controlled region or metadata as authorization. A trusted
// deployment supplies its verified territory policy; unknown region fails closed.
// This fixture includes NO actual commercial clearance or provider license.
export const clearedCommercialTranslations:readonly Clearance[]=Object.freeze([]);
