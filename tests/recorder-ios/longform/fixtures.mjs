import {scripts} from './samples.mjs';
import {matches} from '../cloud/multipart.mjs';
import {check} from '../cloud/fixtures.mjs';
export {matches};
export const seconds=390;
export const maxBytes=5_500_000;
export const sermons=['en','es'].map((lang,i)=>({lang,id:'61248115-0a13-48d4-8df6-8a72a331e20'+i,
 ...scripts[lang],parts:[scripts[lang].opening+' '+scripts[lang].seam,scripts[lang].seam+' '+scripts[lang].closing]}));
const words=s=>s.toLowerCase().normalize('NFC').match(/[\p{L}\p{N}]+/gu)??[];
export function verifyJoin(text,f){
 const full=' '+words(text).join(' ')+' ',seam=' '+words(f.seam).join(' ')+' ';
 let count=0;
 for(let at=full.indexOf(seam);at>=0;at=full.indexOf(seam,at+1))count++;
 check(count===1);
 check(matches(text,f.opening+' '+f.seam+' '+f.closing));
 // Check each paragraph independently: a global tolerance must not hide a missing paragraph.
 for(const paragraph of f.opening.split('\n\n')){
  const wanted=words(paragraph),actual=words(text);
  let best=false;
  for(let i=0;i<actual.length&&!best;i++){
   if(actual[i]!==wanted[0])continue;
   for(let n=Math.floor(wanted.length*.9);n<=Math.ceil(wanted.length*1.1)&&!best;n++)
    best=matches(actual.slice(i,i+n).join(' '),paragraph);
  }
  check(best);
 }
}
export function verifyParts(parts){
 check(parts.length===2);
 const bounds=[[0,363000],[357000,390000]];
 for(const [i,p] of parts.entries())check(p.partIndex===i&&p.startMs===bounds[i][0]&&
  Math.abs(p.endMs-bounds[i][1])<=100&&p.sizeBytes>1024&&p.sizeBytes<=maxBytes);
 check(parts[0].endMs-parts[1].startMs===6000);
}
