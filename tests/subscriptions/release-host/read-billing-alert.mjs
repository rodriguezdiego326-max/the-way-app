export function readBillingAlert(reply) {
  const requireValue = (ok, step) => { if (!ok) throw new Error(step); };
  requireValue(reply && !reply.isError, 'query');
  let data = reply.structuredContent;
  if (data == null) {
    requireValue(reply.content?.length === 1 && reply.content[0].type === 'text', 'text block');
    data = reply.content[0].text;
  }
  const decode = v => typeof v === 'string' ? JSON.parse(v) : v;
  const envelope = decode(data);
  let rows = Array.isArray(envelope) ? envelope : envelope?.result;
  if (typeof rows === 'string') {
    const lines = rows.trim().split(/\r?\n/).map(x => x.trim());
    const tags = lines.filter(x => /^<\/?untrusted-data-[\da-f-]+>$/i.test(x));
    if (tags.length) {
      requireValue(tags.length === 2 && tags[0].startsWith('<untrusted-data-') &&
        tags[1] === '</' + tags[0].slice(1) &&
        lines.indexOf(tags[1]) > lines.indexOf(tags[0]), 'boundaries');
      rows = lines.slice(lines.indexOf(tags[0])+1, lines.indexOf(tags[1])).join('\n');
    }
    rows = decode(rows);
  }
  requireValue(Array.isArray(rows) && rows.length === 1 && rows[0] &&
    Object.keys(rows[0]).length === 1, 'single row');
  const a = decode(rows[0].staging_subscription_alert);
  requireValue(a && Array.isArray(a.issue_codes) && typeof a.checked_at === 'string' &&
    Number.isFinite(Date.parse(a.checked_at)), 'alert fields');
  const known = new Set(['STAGING_SCOPE_MISMATCH','SIGNED_PURCHASE_FIXTURE_REQUIRED',
    'ENTITLEMENT_MISMATCH','PURCHASE_BINDING_OVERDUE','NOTIFICATION_JOBS_READY',
    'NOTIFICATION_LEASE_EXPIRED','REFRESH_JOBS_READY','REFRESH_LEASE_EXPIRED',
    'STALE_ACTIVE_LINEAGE','NOTIFICATION_REVIEW_ADDED','REFRESH_REVIEW_ADDED']);
  requireValue(a.issue_codes.every(code => known.has(code)), 'unknown issue');
  requireValue((a.state === 'ALERT' && a.issue_codes.length > 0) ||
    (a.state === 'QUIET' && a.issue_codes.length === 0), 'decision');
  requireValue(a.staging_plan === null || ['family','free'].includes(a.staging_plan), 'plan');
  const counts = ['notification_ready','notification_expired_leases','notification_quarantine',
    'refresh_ready','refresh_expired_leases','refresh_review','stale_active_lineages'];
  const count = n => Number.isSafeInteger(n) && n >= 0;
  requireValue(typeof a.queue_counts?.billing_enabled === 'boolean' &&
    counts.every(k => count(a.queue_counts[k])) && count(a.new_notification_reviews) &&
    count(a.new_refresh_reviews) && count(a.overdue_unbound_periods), 'counts');
  if (a.state === 'QUIET') {
    const q = a.queue_counts;
    requireValue(['MATCHED','ACTIVE_PURCHASE_AWAITING_BINDING'].includes(a.staging_status)
      && a.staging_plan !== null && !q.billing_enabled && !a.overdue_unbound_periods
      && !q.notification_ready && !q.notification_expired_leases && !q.refresh_ready
      && !q.refresh_expired_leases && !q.stale_active_lineages && !a.new_notification_reviews
      && !a.new_refresh_reviews && q.notification_quarantine <= 6 && q.refresh_review <= 3,
      'contradictory quiet status');
  }
  return a;
}
