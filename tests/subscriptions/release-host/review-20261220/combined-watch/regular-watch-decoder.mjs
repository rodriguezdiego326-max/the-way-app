// Strict decoder for the read-only regular Sandbox aggregate watch.
// No database or network calls. Treat connector replies as untrusted values.
export function readRegularWatch(reply) {
  const requireValue = (ok, step) => { if (!ok) throw new Error(step); };
  const decode = v => typeof v === 'string' ? JSON.parse(v) : v;
  requireValue(reply && !reply.isError, 'regular query');
  let raw = reply.structuredContent;
  if (raw == null) {
    requireValue(reply.content?.length === 1 && reply.content[0].type === 'text', 'regular text block');
    raw = reply.content[0].text;
  }
  const envelope = decode(raw);
  let rows = Array.isArray(envelope) ? envelope : envelope?.result;
  if (typeof rows === 'string') {
    const lines = rows.trim().split(/\r?\n/).map(x => x.trim());
    const tags = lines.filter(x => /^<\/?untrusted-data-[\da-f-]+>$/i.test(x));
    if (tags.length) {
      requireValue(tags.length === 2 && tags[0].startsWith('<untrusted-data-') &&
        tags[1] === '</' + tags[0].slice(1) && lines.indexOf(tags[1]) > lines.indexOf(tags[0]),
        'regular boundaries');
      rows = lines.slice(lines.indexOf(tags[0])+1,lines.indexOf(tags[1])).join('\n');
    }
    rows = decode(rows);
  }
  requireValue(Array.isArray(rows) && rows.length === 1 && rows[0] &&
    Object.keys(rows[0]).length === 1 && Object.hasOwn(rows[0],'regular_sandbox_renewal_watch'),
    'regular single row');
  const a = decode(rows[0].regular_sandbox_renewal_watch);
  const known = new Set(['SCOPE_MISMATCH','SIGNED_FIXTURE_REQUIRED','REVIEW_SCOPE_OR_PERIOD_CONFLICT',
    'REVIEW_LIFECYCLE_EVENT','REVIEW_RECEIPT_OR_NOTICE','CURRENT_RECEIPT_MATCHED',
    'REVIEW_UNMATCHED_RECENT_NOTICE','NEXT_BOUNDARY_NOTICE_RECEIVED','CURRENT_RECEIPT_OVERDUE',
    'CURRENT_RECEIPT_AWAITING','NO_CURRENT_RECEIPT_NO_ORDINARY_SUCCESSOR']);
  const keys = ['checked_at','status','scope_verified','recorded_receipts','current_receipts',
    'historical_notices_awaiting_receipt','recent_notices_awaiting_receipt','latest_paid_end',
    'latest_recorded_at','latest_notice_received_at','recent_notice_received_at',
    'latest_notice_to_receipt_seconds','latest_post_boundary_recording_delay_seconds'];
  requireValue(a && Object.keys(a).length === keys.length && keys.every(k=>Object.hasOwn(a,k)) &&
    known.has(a.status), 'regular fields/status');
  const count = n => Number.isSafeInteger(n) && n >= 0;
  const date = d => typeof d === 'string' && Number.isFinite(Date.parse(d));
  requireValue(date(a.checked_at) && [true,false,null].includes(a.scope_verified) &&
    ['recorded_receipts','current_receipts','historical_notices_awaiting_receipt',
      'recent_notices_awaiting_receipt'].every(k=>count(a[k])) &&
    a.current_receipts <= a.recorded_receipts, 'regular counts/scope');
  requireValue(['latest_paid_end','latest_recorded_at','latest_notice_received_at',
    'recent_notice_received_at'].every(k=>a[k]===null||date(a[k])) &&
    (a.latest_notice_to_receipt_seconds===null||Number.isSafeInteger(a.latest_notice_to_receipt_seconds)) &&
    (a.latest_post_boundary_recording_delay_seconds===null||count(a.latest_post_boundary_recording_delay_seconds)),
    'regular timestamps/delays');
  const now=Date.parse(a.checked_at), end=Date.parse(a.latest_paid_end);
  const current=a.current_receipts, recent=a.recent_notices_awaiting_receipt;
  if (a.status==='SCOPE_MISMATCH') requireValue(a.scope_verified!==true,'regular scope contradiction');
  else requireValue(a.scope_verified===true,'regular unverified scope');
  if(a.recorded_receipts===0) requireValue(a.latest_paid_end===null && a.latest_recorded_at===null &&
    current===0,'regular empty receipt contradiction');
  else requireValue(date(a.latest_paid_end) && date(a.latest_recorded_at) &&
    Date.parse(a.latest_recorded_at)<=now,'regular receipt dates');
  requireValue((recent===0 && a.recent_notice_received_at===null) ||
    (recent>0 && date(a.recent_notice_received_at) && Date.parse(a.recent_notice_received_at)<=now),
    'regular recent notice contradiction');
  switch(a.status) {
    case 'SCOPE_MISMATCH': break;
    case 'SIGNED_FIXTURE_REQUIRED':
      requireValue(a.recorded_receipts===0,'regular missing fixture contradiction'); break;
    case 'CURRENT_RECEIPT_MATCHED':
      requireValue(current===1 && recent===0 && end>now && date(a.latest_notice_received_at),'regular matched contradiction'); break;
    case 'NEXT_BOUNDARY_NOTICE_RECEIVED':
      requireValue(current===1 && recent===1 && end>now && date(a.latest_notice_received_at),'regular boundary contradiction'); break;
    case 'CURRENT_RECEIPT_OVERDUE':
      requireValue(current===0 && recent===1 && now-end>=120000 && date(a.latest_notice_received_at),'regular overdue contradiction'); break;
    case 'CURRENT_RECEIPT_AWAITING':
      requireValue(current===0 && recent===1 && now>=end && now-end<120000 && date(a.latest_notice_received_at),'regular awaiting contradiction'); break;
    case 'NO_CURRENT_RECEIPT_NO_ORDINARY_SUCCESSOR':
      requireValue(current===0 && recent===0 && now>=end && date(a.latest_notice_received_at),'regular no successor contradiction'); break;
    default: requireValue(a.recorded_receipts>0,'regular review contradiction');
  }
  return a;
}

// Distinct incident identities: never equate staging QUIET with regular health.
// No alert destination, credentials or transmission; returns an aggregate decision.
export function classifyRegularWatch(a) {
  const baselineHistorical=4;
  const recognizedRoutine=['CURRENT_RECEIPT_MATCHED','NEXT_BOUNDARY_NOTICE_RECEIVED','CURRENT_RECEIPT_AWAITING'];
  const codes=[];
  if(!recognizedRoutine.includes(a.status)) codes.push('REGULAR_'+a.status);
  if(a.historical_notices_awaiting_receipt>baselineHistorical) codes.push('REGULAR_HISTORICAL_GAP_INCREASE');
  // An ordinary matched receipt does not resolve historical or grace gates.
  const knownIncident = a.status==='CURRENT_RECEIPT_OVERDUE' &&
    Date.parse(a.latest_paid_end)===Date.parse('2026-12-20T20:18:05Z') &&
    a.historical_notices_awaiting_receipt===4 && a.recent_notices_awaiting_receipt===1 &&
    a.recorded_receipts===27;
  const knownIncidentSuppression = knownIncident &&
    Date.parse(a.checked_at)<Date.parse('2026-12-21T02:37:06Z');
  const incidentKey=codes.length?JSON.stringify([codes,a.latest_paid_end===null?null:Date.parse(a.latest_paid_end),
    a.recent_notices_awaiting_receipt,a.historical_notices_awaiting_receipt]):null;
  return {codes,incidentKey,knownIncidentSuppression,
    ordinaryMatched:a.status==='CURRENT_RECEIPT_MATCHED',
    historicalOpen:a.historical_notices_awaiting_receipt>0};
}
