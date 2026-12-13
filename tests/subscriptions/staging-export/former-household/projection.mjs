// Read-only requester action projection. No provider calls or data mutations.
const household=`JOIN public.family_profiles f ON f.id=m.family_profile_id
 WHERE m.profile_id=v_actor AND private.is_family_account_member(m.family_profile_id)
 AND ((m.role='OWNER' AND f.profile_id=v_actor) OR (m.role='ADULT' AND f.profile_id<>v_actor))`;
export const from=`public.family_invitations r JOIN public.family_profiles f ON f.id=r.family_profile_id
 WHERE (r.created_by_profile_id=v_actor OR r.accepted_by_profile_id=v_actor)
 AND f.profile_id IS NOT NULL AND f.profile_id<>v_actor
 AND NOT EXISTS(SELECT FROM public.family_account_memberships m
 WHERE m.profile_id=v_actor AND m.family_profile_id=r.family_profile_id)`;
export const fields={
 participant_role:"CASE WHEN r.created_by_profile_id=v_actor AND r.accepted_by_profile_id=v_actor THEN 'both' WHEN r.created_by_profile_id=v_actor THEN 'issuer' ELSE 'acceptor' END",
 issued_at:'CASE WHEN r.created_by_profile_id=v_actor THEN r.created_at ELSE NULL END',
 accepted_at:'CASE WHEN r.accepted_by_profile_id=v_actor THEN r.accepted_at ELSE NULL END',
};
export function buildFormerHouseholdProjection(){
 const obj=`jsonb_build_object(${Object.entries(fields).map(([k,v])=>`'${k}',${v}`).join(',')})`;
 return `-- Opt-in v7 own-action history; does not restore household access.
CREATE FUNCTION private.former_household_invitation_records_v1() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_actor uuid; v_scope jsonb; v_rows jsonb; v_result jsonb; v_count integer; v_size bigint;
BEGIN
 v_actor:=private.staging_export_actor();
 IF v_actor IS NULL OR v_actor IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'data_export_unavailable'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',m.id,'family_profile_id',m.family_profile_id,'role',m.role) ORDER BY m.id),'[]'::jsonb)
 INTO v_scope FROM public.family_account_memberships m ${household};
 IF jsonb_array_length(v_scope)>1 OR (SELECT count(*) FROM public.family_account_memberships WHERE profile_id=v_actor)<>jsonb_array_length(v_scope)
 THEN RAISE EXCEPTION 'data_export_unavailable'; END IF;
 -- Broken own-action provenance rejects the whole result; never invent dates.
 IF EXISTS(SELECT FROM ${from}
 AND ((r.created_by_profile_id=v_actor AND (r.created_at IS NULL OR NOT isfinite(r.created_at)))
 OR (r.accepted_by_profile_id=v_actor AND (r.accepted_at IS NULL OR NOT isfinite(r.accepted_at)
 OR r.created_at IS NULL OR NOT isfinite(r.created_at) OR r.accepted_at<r.created_at))))
 THEN RAISE EXCEPTION 'data_export_unavailable'; END IF;
 SELECT count(*) INTO v_count FROM (SELECT 1 FROM ${from} LIMIT 50001) bounded;
 IF v_count>50000 THEN RAISE EXCEPTION 'data_export_unavailable'; END IF;
 SELECT coalesce(sum(octet_length(${obj}::text)),0) INTO v_size FROM ${from};
 IF v_size>26214400 THEN RAISE EXCEPTION 'data_export_unavailable'; END IF;
 SELECT coalesce(jsonb_agg(${obj} ORDER BY r.id),'[]'::jsonb) INTO v_rows FROM ${from};
 v_result:=jsonb_build_object('schema_version',1,'profile_id',v_actor,'scope_memberships',v_scope,
 'table_counts',jsonb_build_object('former_household_invitation_history',v_count),'former_household_invitation_history',v_rows);
 IF octet_length(v_result::text)>26214400 THEN RAISE EXCEPTION 'data_export_unavailable'; END IF;
 RETURN v_result;
EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'data_export_unavailable' USING ERRCODE='42501';
END;
$$;
REVOKE ALL ON FUNCTION private.former_household_invitation_records_v1() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.former_household_invitation_records_v1() TO authenticated;
CREATE FUNCTION public.export_my_former_household_invitations_v1() RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT private.former_household_invitation_records_v1()
$$;
REVOKE ALL ON FUNCTION public.export_my_former_household_invitations_v1() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.export_my_former_household_invitations_v1() TO authenticated;
`;
}
