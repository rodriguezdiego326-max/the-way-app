// Candidate only: explicit source clearance is required in commercial mode.
// Metadata alone is not permission. Entries are reviewed server-side source
// identifiers, not request parameters. No actual clearances are asserted.
export type CommercialSourceClearance = Readonly<{
 sourceId:string; title:string; rightsReference:string;
 commercialAI:true; worldwide:true; expiresAt:string;
}>;
export const commercialSourceClearances:readonly CommercialSourceClearance[]=Object.freeze([]);
export function commercialSourceAllowed(source:Record<string,unknown>,clearances:readonly CommercialSourceClearance[]=commercialSourceClearances,now:number=Date.now()):boolean{
 if(typeof source.id!=='string'||!source.id||typeof source.title!=='string'||!source.title.trim()||
 source.verified!==true||source.content_status!=='verified'||source.public_domain!==true||
 source.copyright_status!=='public_domain'||typeof source.license_type!=='string'||!['biblical_text','public_domain_text','public_domain_translation'].includes(source.license_type)||
 !Number.isFinite(now))return false;
 const matches=clearances.filter(c=>c.sourceId===source.id);
 if(matches.length!==1)return false;
 const c=matches[0], expiry=Date.parse(c.expiresAt);
 return c.title===source.title&&typeof c.rightsReference==='string'&&c.rightsReference.trim().length>0&&
 c.commercialAI===true&&c.worldwide===true&&Number.isFinite(expiry)&&expiry>now;
}

// Only stable server identifiers can enter a PostgREST in-filter. Check the
// returned title, metadata and clearance again before accepting a match.
export function eligibleCommercialSourceIds(
 clearances:readonly CommercialSourceClearance[]=commercialSourceClearances,
 now=Date.now(),
):string[]{
 const unique=new Map<string,number>();
 for(const c of clearances)unique.set(c.sourceId,(unique.get(c.sourceId)??0)+1);
 return clearances.filter(c=>typeof c.sourceId==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(c.sourceId)
  &&unique.get(c.sourceId)===1&&c.worldwide===true&&c.commercialAI===true
  &&typeof c.rightsReference==='string'&&c.rightsReference.trim().length>0
  &&typeof c.title==='string'&&c.title.trim().length>0&&Date.parse(c.expiresAt)>now
 ).map(c=>c.sourceId).slice(0,50);
}
