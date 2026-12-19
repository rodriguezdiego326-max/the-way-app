// Candidate only: explicit source clearance is required in commercial mode.
// Metadata alone is not permission. Entries are reviewed server-side source
// identifiers, not request parameters. No actual clearances are asserted.
export type CommercialSourceClearance = Readonly<{
 sourceId:string; title:string; rightsReference:string;
 commercialAI:true; worldwide:true; expiresAt:string;
}>;
export const commercialSourceClearances:readonly CommercialSourceClearance[]=Object.freeze([]);
// Use a single UTC deadline for both source lookup and display. Date.parse
// alone can normalize a nonexistent date or accept an ambiguous local time.
function active(c:CommercialSourceClearance,now:number):boolean {
 if(!Number.isFinite(now)||typeof c.expiresAt!=='string'||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(c.expiresAt))return false;
 const expires=Date.parse(c.expiresAt);
 if(!Number.isFinite(expires)||expires<=now)return false;
 const iso=new Date(expires).toISOString();
 if(c.expiresAt!==iso&&c.expiresAt!==iso.replace('.000Z','Z'))return false;
 return typeof c.sourceId==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(c.sourceId)
  &&typeof c.title==='string'&&c.title.trim().length>0
  &&typeof c.rightsReference==='string'&&c.rightsReference.trim().length>0
  &&c.commercialAI===true&&c.worldwide===true;
}
export function commercialSourceAllowed(source:Record<string,unknown>,clearances:readonly CommercialSourceClearance[]=commercialSourceClearances,now:number=Date.now()):boolean{
 if(typeof source.id!=='string'||!source.id||typeof source.title!=='string'||!source.title.trim()||
 source.verified!==true||source.content_status!=='verified'||source.public_domain!==true||
 source.copyright_status!=='public_domain'||typeof source.license_type!=='string'||!['biblical_text','public_domain_text','public_domain_translation'].includes(source.license_type)||
 !Number.isFinite(now))return false;
 if(!Array.isArray(clearances))return false;
 const matches=clearances.filter(c=>c?.sourceId===source.id);
 if(matches.length!==1)return false;
 return matches[0].title===source.title&&active(matches[0],now);
}

// Only stable server identifiers can enter a PostgREST in-filter. Check the
// returned title, metadata and clearance again before accepting a match.
export function eligibleCommercialSourceIds(
 clearances:readonly CommercialSourceClearance[]=commercialSourceClearances,
 now=Date.now(),
):string[]{
 if(!Array.isArray(clearances))return [];
 const unique=new Map<string,number>();
 for(const c of clearances)if(c)unique.set(c.sourceId,(unique.get(c.sourceId)??0)+1);
 return clearances.filter(c=>c&&unique.get(c.sourceId)===1&&active(c,now))
  .map(c=>c.sourceId).slice(0,50);
}
