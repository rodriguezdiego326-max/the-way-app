// Operator entrypoint. No SQL mutation, receipt submission or entitlement change.
// No raw proof, snapshot or key material is printed. Requires separately scoped Apple read authority.
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {bundle,project,qualifyProofs,qualifySnapshot} from './qualify-history.mjs';

async function main() {
  if(process.argv.length!==3||process.argv[2]!=='--authorized-sandbox-history-read')
    throw Error('explicit_operator_authorization_required');
  const env=process.env;
  if(env.PGHOST!==`db.${project}.supabase.co`||env.PGDATABASE!=='postgres'||
     env.PGSSLMODE!=='verify-full'||!env.PGUSER||env.PGSERVICE||env.PGHOSTADDR||
     env.PGOPTIONS||(env.PGPORT&&env.PGPORT!=='5432')||env.PGSSLCERTMODE==='disable'||!env.PGSSLROOTCERT||!env.PGPASSWORD)
    throw Error('staging_connection_scope');
  const readSnapshot=async()=>{
    try{
      const row=execFileSync('psql',['-X','-qAt','-v','ON_ERROR_STOP=1','-f',fileURLToPath(new URL('./snapshot.sql',import.meta.url))],
        {env:{PATH:env.PATH,PGHOST:env.PGHOST,PGPORT:'5432',PGDATABASE:env.PGDATABASE,PGUSER:env.PGUSER,PGPASSWORD:env.PGPASSWORD,PGSSLMODE:'verify-full',PGSSLROOTCERT:env.PGSSLROOTCERT,PGOPTIONS:'-c default_transaction_read_only=on -c statement_timeout=10000',PGCONNECT_TIMEOUT:'10'},
         timeout:20000,maxBuffer:2_000_000,encoding:'utf8',stdio:['ignore','pipe','pipe']});
      return JSON.parse(row.trim());
    }catch{throw Error('staging_snapshot_unavailable');}
  };
  const snapshot=await readSnapshot();
  qualifySnapshot(snapshot,Date.now());
  const {APP_STORE_KEY_ID:keyId,APP_STORE_ISSUER_ID:issuerId,APP_STORE_PRIVATE_KEY:key,
    APPLE_ROOT_G3_PATH:rootPath}=env;
  if(!keyId||!issuerId||!key||!rootPath) throw Error('apple_read_credentials_missing');
  const root=readFileSync(rootPath);
  if(createHash('sha256').update(root).digest('hex')!=='63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179')
    throw Error('apple_root_mismatch');
  // npm lock must pin 3.1.0, the same SDK generation as the deployed verifier.
  const {AppStoreServerAPIClient,Environment,SignedDataVerifier}=await import('@apple/app-store-server-library');
  const client=new AppStoreServerAPIClient(key,keyId,issuerId,bundle,Environment.SANDBOX);
  const verifier=new SignedDataVerifier([root],true,Environment.SANDBOX,bundle);
  const result=await qualifyProofs(snapshot,{
    now:Date.now,getTransactionInfo:id=>client.getTransactionInfo(id),
    verifyTransaction:jws=>verifier.verifyAndDecodeTransaction(jws),
    recheckSnapshot:readSnapshot,
  });
  console.log(JSON.stringify(result));
}
main().catch(()=>{console.error('History-only qualification stopped; no entitlement or database change.');process.exitCode=1;});
