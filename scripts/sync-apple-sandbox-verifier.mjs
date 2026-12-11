// Keep the owner-only sandbox verifier identical to the Apple-verified receiver runtime.
import {readFileSync,writeFileSync} from 'node:fs';
import {buildAppleEdgeVerifier} from './build-apple-edge-verifier.mjs';
const source=new URL('../tests/subscriptions/hosted-sandbox/',import.meta.url);
const destination=new URL('../supabase/functions/apple-subscription-sandbox/',import.meta.url);
if(readFileSync(new URL('apple-verifier.mjs',source),'utf8')!==buildAppleEdgeVerifier())throw Error('regenerate_and_review_apple_verifier_first');
for(const name of ['apple-verifier.mjs','crypto-compat.ts','jwt-compat.ts','verifier-diagnostics.ts','APPLE-LICENSE.txt']){
 writeFileSync(new URL(name,destination),readFileSync(new URL(name,source)));
}
