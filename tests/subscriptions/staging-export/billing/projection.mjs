// Offline candidate only. This module generates SQL; it never connects to a host.
// No caller-selected account, dynamic SQL, credential fields, or billing writes.
const ownMembership = alias => `JOIN public.family_account_memberships m ON m.id=${alias}.membership_id AND m.profile_id=${alias}.account_id WHERE ${alias}.account_id=v_actor`;
const ownedNotification = `JOIN billing_candidate.lineages l ON l.original_transaction_id=n.original_transaction_id AND l.account_id=v_actor
 JOIN billing_candidate.transaction_owners t ON t.transaction_id=n.transaction_id AND t.original_transaction_id=l.original_transaction_id
 WHERE n.environment='Production' AND n.kind='reconcile'`;
export const projections = {
 billing_adult_review_requests: {relation:'adult_review_requests', from:`billing_candidate.adult_review_requests r ${ownMembership('r')}`, order:'r.membership_id', fields:{requested_at:'r.requested_at',state:'r.state',reviewed_at:'r.reviewed_at'}},
 billing_adult_review_audit: {relation:'adult_review_audit', from:`billing_candidate.adult_review_audit r ${ownMembership('r')}`, order:'r.recorded_at,r.event_id', fields:{action:'r.action',recorded_at:'r.recorded_at'}},
 billing_adult_eligibility: {relation:'family_adult_eligibility', from:`billing_candidate.family_adult_eligibility r ${ownMembership('r')}`, order:'r.membership_id', fields:{verified_at:'r.verified_at',expires_at:'r.expires_at'}},
 billing_daily_usage: {relation:'daily_usage', from:'billing_candidate.daily_usage r WHERE r.account_id=v_actor',order:'r.day_utc,r.feature',fields:{day_utc:'r.day_utc',feature:'r.feature',used:'r.used'}},
 billing_family_seats: {relation:'family_seats',from:'billing_candidate.family_seats r WHERE r.purchaser_id=v_actor OR r.recipient_id=v_actor',order:'r.created_at,r.invitation_id',fields:{participant_role:"CASE WHEN r.purchaser_id=v_actor THEN 'purchaser' ELSE 'recipient' END",state:'r.state',created_at:'r.created_at',expires_at:'r.expires_at',accepted_at:'r.accepted_at',revoked_at:'r.revoked_at'}},
 billing_purchase_lineages: {relation:'lineages',from:'billing_candidate.lineages l WHERE l.account_id=v_actor',order:'l.original_transaction_id',fields:{original_transaction_id:'l.original_transaction_id'}},
 billing_transaction_ownership: {relation:'transaction_owners',from:'billing_candidate.transaction_owners t JOIN billing_candidate.lineages l ON l.original_transaction_id=t.original_transaction_id WHERE l.account_id=v_actor',order:'t.original_transaction_id,t.transaction_id',fields:{original_transaction_id:'t.original_transaction_id',transaction_id:'t.transaction_id'}},
 billing_observations: {relation:'observations',from:'billing_candidate.observations o JOIN billing_candidate.lineages l ON l.original_transaction_id=o.original_transaction_id AND l.account_id=o.account_id WHERE o.account_id=v_actor',order:'o.original_transaction_id,o.observed_at',fields:{original_transaction_id:'o.original_transaction_id',transaction_id:'o.transaction_id',observed_at:'o.observed_at',signed_at:'o.signed_at',product_id:'o.product_id',apple_status:'o.apple_status',expires_at:'o.expires_at',eligible:'o.eligible',environment:'o.environment'}},
 billing_grace_evidence: {relation:'grace_evidence',from:'billing_candidate.grace_evidence g JOIN billing_candidate.observations o ON o.original_transaction_id=g.original_transaction_id AND o.observed_at=g.observed_at JOIN billing_candidate.lineages l ON l.original_transaction_id=o.original_transaction_id AND l.account_id=o.account_id WHERE o.account_id=v_actor',order:'g.original_transaction_id,g.observed_at',fields:{original_transaction_id:'g.original_transaction_id',observed_at:'g.observed_at',renewal_signed_at:'g.renewal_signed_at',grace_expires_at:'g.grace_expires_at',paid_renewal:'g.paid_renewal'}},
 billing_notifications: {relation:'notification_inbox',from:`billing_candidate.notification_inbox n ${ownedNotification}`,order:'n.received_at,n.notification_id',fields:{original_transaction_id:'n.original_transaction_id',transaction_id:'n.transaction_id',environment:'n.environment',notification_type:'n.notification_type',signed_at:'n.signed_at',received_at:'n.received_at',state:'n.state'}},
 billing_notification_reviews: {relation:'notification_review',from:`billing_candidate.notification_review r JOIN billing_candidate.notification_inbox n ON n.environment=r.environment AND n.notification_id=r.notification_id ${ownedNotification}`,order:'r.recorded_at,r.notification_id',fields:{original_transaction_id:'n.original_transaction_id',transaction_id:'n.transaction_id',reason:'r.reason',recorded_at:'r.recorded_at'}},
 billing_refresh_jobs: {relation:'refresh_jobs',from:'billing_candidate.refresh_jobs r JOIN billing_candidate.lineages l ON l.original_transaction_id=r.original_transaction_id WHERE l.account_id=v_actor',order:'r.original_transaction_id',fields:{original_transaction_id:'r.original_transaction_id',state:'r.state'}},
};

export function buildBillingProjection(){
 const steps=Object.entries(projections).map(([category,p])=>`
 SELECT count(*) INTO v_count FROM (SELECT 1 FROM ${p.from} LIMIT 50001) bounded;
 v_total:=v_total+v_count;
 IF v_total>50000 THEN RAISE EXCEPTION 'data_export_unavailable'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object(${Object.entries(p.fields).map(([k,v])=>`'${k}',${v}`).join(',')}) ORDER BY ${p.order}),'[]'::jsonb)
 INTO v_rows FROM ${p.from};
 v_counts:=v_counts||jsonb_build_object('${category}',v_count);
 v_result:=v_result||jsonb_build_object('${category}',v_rows);
 IF octet_length(v_result::text)>26214400 THEN RAISE EXCEPTION 'data_export_unavailable'; END IF;`).join('\n');
 return `-- A-17 billing projection candidate: no production migration or automatic installation.
CREATE FUNCTION public.export_my_billing_records_v1() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_actor uuid; v_count integer; v_total integer:=0; v_rows jsonb;
 v_counts jsonb:='{}'::jsonb; v_result jsonb:='{}'::jsonb;
BEGIN
 v_actor:=private.staging_export_actor();
 IF v_actor IS NULL THEN RAISE EXCEPTION 'data_export_unavailable'; END IF;
 ${steps}
 v_result:=v_result||jsonb_build_object('schema_version',1,'profile_id',v_actor,'table_counts',v_counts);
 IF octet_length(v_result::text)>26214400 THEN RAISE EXCEPTION 'data_export_unavailable'; END IF;
 RETURN v_result;
EXCEPTION WHEN OTHERS THEN
 RAISE EXCEPTION 'data_export_unavailable' USING ERRCODE='42501';
END;
$$;
REVOKE ALL ON FUNCTION public.export_my_billing_records_v1() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.export_my_billing_records_v1() TO authenticated;
`;
}
