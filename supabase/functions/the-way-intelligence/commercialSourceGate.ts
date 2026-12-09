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
 source.copyright_status!=='public_domain'||!['biblical_text','public_domain_text','public_domain_translation'].includes(String(source.license_type))||
 !Number.isFinite(now))return false;
 const matches=clearances.filter(c=>c.sourceId===source.id);
 if(matches.length!==1)return false;
 const c=matches[0], expiry=Date.parse(c.expiresAt);
 return c.title===source.title&&typeof c.rightsReference==='string'&&c.rightsReference.trim().length>0&&
 c.commercialAI===true&&c.worldwide===true&&Number.isFinite(expiry)&&expiry>now;
}
