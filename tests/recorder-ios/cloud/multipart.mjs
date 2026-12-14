import {samples} from './sermon-samples.mjs';
import {check} from './fixtures.mjs';

export const sermons=['en','es'].map((lang,i)=>{
 const [first,last]=samples[lang].split('\n');
 const seam=first.slice(first.lastIndexOf('. ',first.length-2)+2);
 return {lang,id:'b3694f6d-e216-47ae-a456-723afa7ffab'+i,seam,parts:[first,seam+' '+last]};
});
function words(s){
 return s.toLowerCase().normalize('NFC').match(/[\p{L}\p{N}]+/gu)??[];
}
// Word edit distance tolerates punctuation and minor ASR variation, never a missing join.
export function matches(text,expected){
 const a=words(text),b=words(expected);
 if(!b.length||Math.abs(a.length-b.length)>b.length*.12)return false;
 let row=b.map((_,i)=>i+1);row.unshift(0);
 for(const [i,w] of a.entries()){
  const next=[i+1];
  for(const [j,v] of b.entries())next.push(Math.min(row[j+1]+1,next[j]+1,row[j]+Number(w!==v)));
  row=next;
 }
 return row[b.length]<=b.length*.12;
}
export function verifyJoin(text,sermon){
 const phrase=words(sermon.seam).join(' ');
 const full=' '+words(text).join(' ')+' ';
 check(full.split(' '+phrase+' ').length===2&&!full.includes(phrase+' '+phrase));
 check(matches(text,samples[sermon.lang]));
}
