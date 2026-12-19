// Compare price evidence with the approved US plan specification.
// Never supply these values to the app. StoreKit remains the source at checkout.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const specification=read('../../../docs/subscription-launch.md');
const snapshot=JSON.parse(read('../evidence/APPLE-LAUNCH-READBACK-2026-12-15.json'));
export const historical=[snapshot.verifiedPrice];
// Pin the association independently of the product rows being reviewed.
// An Apple ID can be unique and still refer to the wrong duration.
const appleIds=new Map([
 ['com.rfgforge.solapath.plus.monthly','6840272143'],
 ['com.rfgforge.solapath.plus.annual','6840272973'],
 ['com.rfgforge.solapath.family.monthly','6840273137'],
 ['com.rfgforge.solapath.family.annual','6840273488']
]);
const amounts=new Map();
for(const [title,plan] of [['Personal Plus','plus'],['Family','family']]){
 const rows=specification.split('\n').filter(row=>row.startsWith('| '+title+' |'));
 if(rows.length!==1)throw Error('review specification');
 const [,name,monthly,annual]=rows[0].split('|').map(field=>field.trim());
 if(name!==title||![monthly,annual].every(v=>/^[1-9]\d*\.\d{2}$/.test(v)))throw Error('review USD format');
 for(const [period,amount] of Object.entries({monthly,annual}))amounts.set('com.rfgforge.solapath.'+plan+'.'+period,amount);
}
export function reconcile(samples=historical,products=snapshot.products){
 if(!Array.isArray(samples)||!Array.isArray(products)||products.length!==4||
   new Set(products.map(p=>p.appleId)).size!==4||new Set(products.map(p=>p.productId)).size!==4)
  throw Error('review catalog');
 const seen=new Set();
 for(const sample of samples){
  if(!amounts.has(sample.productId)||seen.has(sample.productId)||
     ('appleId' in sample&&sample.appleId!==appleIds.get(sample.productId)))throw Error('ambiguous price evidence');
  seen.add(sample.productId);
 }
 return products.map(p=>{
  const target=amounts.get(p.productId);
  if(!target||p.duration!==(p.productId.endsWith('.annual')?'1 year':'1 month')||
    p.level!==(p.productId.includes('.family.')?1:2)||p.appleId!==appleIds.get(p.productId)||
    ('url' in p&&p.url!=='https://appstoreconnect.apple.com/apps/6803636196/distribution/subscriptions/'+p.appleId))throw Error('review product mapping');
  const row=samples.find(s=>s.productId===p.productId);
  const state=!row?'missing':row.storefront!=='United States'||row.currency!=='USD'?'wrong_storefront':
   row.price!==target?'price_difference':'price_match';
  return {productId:p.productId,appleId:p.appleId,approvedUSD:target,state};
 });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
 console.log(JSON.stringify({historicalDate:snapshot.reviewDateCentral,products:reconcile(),
   eligibility:'unverified',liveCheck:'required'},null,2));
