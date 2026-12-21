// Candidate-only Ask fixture; preserve the earlier combined Staging packet's pins.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
export function askFiles(){
 const readAsk=(name,hash)=>{
  const code=read('../../../supabase/functions/the-way-intelligence/'+name);
  assert.equal(createHash('sha256').update(code).digest('hex'),hash,'review '+name);
  assert.doesNotMatch(code,/globalThis|XMLHttpRequest|WebSocket|import\(/);
  return code;
 };
 const source=readAsk('index.ts','18053385d524b788c548d16fced2718cb00f4de146c2165a4fdb429a93f40b14');
 const lines=source.split('\n');
 const imports=lines.slice(1,4).join('\n');
 const body=lines.slice(4).join('\n').trimEnd()
  .replace('Deno.serve(async (req: Request) => {','return async (req: Request) => {')
  .replace(/\}\);$/,'}');
 assert.ok(!body.includes('Deno.serve')&&body.includes('return async (req: Request) => {'));
 const wrapper=`
export function askFixture(fetch:any){
 const env:Record<string,string>={
  SUPABASE_URL:'https://fixture.invalid',SUPABASE_ANON_KEY:'fixture',SUPABASE_SERVICE_ROLE_KEY:'fixture',
  SOLAPATH_PREMIUM_ENFORCEMENT_ENABLED:'true',SOLAPATH_COMMERCIAL_CONTENT_ENFORCEMENT_ENABLED:'true',
  AI_PROVIDER:'openai',AI_RETRY_COUNT:'0',OPENAI_API_KEY:'local-test-only'
 };
 const Deno={env:{get:(name:string)=>env[name]}};
 const console={warn:()=>{},error:()=>{},log:()=>{}};
`;
 return [
  {name:'ask-handler.ts',content:imports+wrapper+body+'\n}\n'},
  {name:'continuity-ask.ts',content:read('continuity-ask.ts')},
  ...Object.entries({
   'commercialSourceGate.ts':'fc69da57da04cca0ebddf4e0e49641e6168c13300710dc1e775c1aec89d61fd3',
   'askContext.ts':'ca49766329ce610c3fa5769b307e3d478bba2a6a93a8cdd786bb1332a48593d6',
   'subscriptionGate.ts':'d055f9fa4d01d687e8cfdd9dad7af3fc2a110a91f268f55025e9641e1a8b4c0d'
  }).map(([name,digest])=>({name,content:readAsk(name,digest)}))
 ];
}
