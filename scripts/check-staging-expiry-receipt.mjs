// Offline consistency check only. Independently verify the artifact's GitHub origin.
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function consistentReceipt(raw, runId, sourceCommit) {
  if (typeof raw !== 'string' || raw.length > 16384 ||
      typeof runId !== 'string' || !/^[1-9]\d{0,19}$/.test(runId) ||
      typeof sourceCommit !== 'string' || !/^[a-f0-9]{40}$/.test(sourceCommit)) return false;
  try {
    const { checkedAtUtc, cases } = JSON.parse(raw);
    if (new Date(checkedAtUtc).toISOString() !== checkedAtUtc) return false;
    const authStatus = cases[2].httpStatus;
    const edgeReason = cases[3].reason;
    if (![401,403].includes(authStatus) ||
        !['auth_jwt_expired','edge_jwt_expired'].includes(edgeReason)) return false;
    // Require the runner's exact serialized form, including key order. This rejects
    // duplicate JSON keys, extra fields, raw provider text and edited summaries.
    const expected = {
      schemaVersion:2, projectRef:'ovtkhdsvbkvqjbkujrqw', functionSlug:'subscription-staging-api',
      scope:'genuine_unmodified_expired_bearer_staging_only', runId, sourceCommit, status:'passed',
      cases:[
        {name:'server_verified_real_user_before_expiry',pass:true,httpStatus:200,layer:'auth'},
        {name:'disabled_status_before_expiry',pass:true,httpStatus:200,layer:'handler'},
        {name:'auth_rejects_expired_issued_bearer',layer:'auth',httpStatus:authStatus,pass:true,reason:'auth_jwt_expired'},
        {name:'edge_gateway_or_handler_rejects_expired_issued_bearer',layer:'edge',httpStatus:401,pass:true,reason:edgeReason},
        {name:'postgrest_rejects_expired_issued_bearer',layer:'postgrest',httpStatus:401,pass:true,reason:'postgrest_jwt_expired'},
      ],
      genuineExpiredBearerQualified:true, fullA03Qualified:false, fullA14Qualified:false,
      fullStageAQualified:false, appleLifecycleQualified:false, requiresDashboardUserCleanup:true,
      dashboardUserDeletionVerified:false, expiryWaitVerified:true, expiryMarginMs:65000, checkedAtUtc,
    };
    return raw === JSON.stringify(expected,null,2)+'\n';
  } catch { return false; }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let valid = false;
  try {
    const [path,id,sha] = process.argv.slice(2);
    const stat = statSync(path);
    valid = stat.isFile() && stat.size <= 16384 && consistentReceipt(readFileSync(path,'utf8'),id,sha);
  } catch { /* Do not print input paths or exception details. */ }
  console.log(valid ? 'receipt_consistent_requires_independent_review' : 'receipt_blocked');
  if (!valid) process.exitCode = 1;
}
