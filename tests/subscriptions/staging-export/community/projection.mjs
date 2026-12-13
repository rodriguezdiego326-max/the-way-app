// Generates read-only SQL. Never connects to a provider or alters rows.
const household=`JOIN public.family_profiles f ON f.id=m.family_profile_id
 WHERE m.profile_id=v_actor AND private.is_family_account_member(m.family_profile_id)
 AND ((m.role='OWNER' AND f.profile_id=v_actor) OR (m.role='ADULT' AND f.profile_id<>v_actor))`;
export const projections={
 community_app_roles:{relation:'private.app_admins',from:'private.app_admins r WHERE r.profile_id=v_actor',order:'r.profile_id',fields:{role:'r.role',active:'r.active',created_at:'r.created_at',updated_at:'r.updated_at'}},
 community_church_profiles:{relation:'public.church_profiles',from:'public.church_profiles r WHERE r.user_id=v_actor',order:'r.id',fields:{name:'r.name',city:'r.city',website:'r.website',created_at:'r.created_at',source:'r.source'}},
 community_circles:{relation:'public.circles',from:'public.circles r WHERE r.owner_profile_id=v_actor',order:'r.id',fields:{name:'r.name',circle_type:'r.circle_type',description:'r.description',privacy:'r.privacy',created_at:'r.created_at',updated_at:'r.updated_at'}},
 community_family_memberships:{relation:'public.family_account_memberships',from:`public.family_account_memberships m ${household}`,order:'m.id',fields:{family_reference:'m.family_profile_id',role:'m.role',joined_at:'m.joined_at'}},
 community_family_invitations:{relation:'public.family_invitations',from:`public.family_invitations r JOIN public.family_account_memberships m ON m.family_profile_id=r.family_profile_id ${household} AND (r.created_by_profile_id=v_actor OR r.accepted_by_profile_id=v_actor)`,order:'r.id',fields:{participant_role:"CASE WHEN r.created_by_profile_id=v_actor AND r.accepted_by_profile_id=v_actor THEN 'both' WHEN r.created_by_profile_id=v_actor THEN 'issuer' ELSE 'acceptor' END",expires_at:'r.expires_at',accepted_at:'r.accepted_at',revoked_at:'r.revoked_at',created_at:'r.created_at'}},
 community_sermons:{relation:'public.sermons',from:'public.sermons r WHERE r.user_id=v_actor',order:'r.id',fields:{date:'r.date',speaker:'r.speaker',title:'r.title',passage:'r.passage',series:'r.series',created_at:'r.created_at'}},
};
export function buildCommunityProjection(){
 const steps=Object.entries(projections).map(([name,p])=>{
  const obj=`jsonb_build_object(${Object.entries(p.fields).map(([k,v])=>`'${k}',${v}`).join(',')})`;
  return `
 SELECT count(*) INTO v_count FROM (SELECT 1 FROM ${p.from} LIMIT 50001) bounded;
 v_total:=v_total+v_count;
 IF v_total>50000 THEN RAISE EXCEPTION 'data_export_unavailable'; END IF;
 SELECT coalesce(sum(octet_length(${obj}::text)),0) INTO v_size FROM ${p.from};
 v_bytes:=v_bytes+v_size;
 IF v_bytes>26214400 THEN RAISE EXCEPTION 'data_export_unavailable'; END IF;
 SELECT coalesce(jsonb_agg(${obj} ORDER BY ${p.order}),'[]'::jsonb) INTO v_rows FROM ${p.from};
 v_counts:=v_counts||jsonb_build_object('${name}',v_count);
 v_result:=v_result||jsonb_build_object('${name}',v_rows);`;
 }).join('\n');
 return `-- A-17 v6 offline candidate. Privileged projection stays in private.
CREATE FUNCTION private.community_export_records_v1() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_actor uuid; v_count integer; v_total integer:=0; v_bytes bigint:=0; v_size bigint;
 v_rows jsonb; v_scope jsonb; v_counts jsonb:='{}'::jsonb; v_result jsonb:='{}'::jsonb;
BEGIN
 v_actor:=private.staging_export_actor();
 IF v_actor IS NULL OR v_actor IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'data_export_unavailable'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',m.id,'family_profile_id',m.family_profile_id,'role',m.role) ORDER BY m.id),'[]'::jsonb)
 INTO v_scope FROM public.family_account_memberships m ${household};
 IF jsonb_array_length(v_scope)>1 OR (SELECT count(*) FROM public.family_account_memberships WHERE profile_id=v_actor)<>jsonb_array_length(v_scope)
 THEN RAISE EXCEPTION 'data_export_unavailable'; END IF;
 ${steps}
 v_result:=v_result||jsonb_build_object('schema_version',1,'profile_id',v_actor,'scope_memberships',v_scope,'table_counts',v_counts);
 IF octet_length(v_result::text)>26214400 THEN RAISE EXCEPTION 'data_export_unavailable'; END IF;
 RETURN v_result;
EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'data_export_unavailable' USING ERRCODE='42501';
END;
$$;
REVOKE ALL ON FUNCTION private.community_export_records_v1() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.community_export_records_v1() TO authenticated;
CREATE FUNCTION public.export_my_community_records_v1() RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT private.community_export_records_v1()
$$;
REVOKE ALL ON FUNCTION public.export_my_community_records_v1() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.export_my_community_records_v1() TO authenticated;
`;
}
