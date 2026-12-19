// Test fixtures only. The restrictive condition narrows the existing owner
// policies without granting any read or write privileges.
export const profileSessionFixture=`
 create policy local_profile_active on public.profiles as restrictive for all to authenticated
  using (id=(select private.staging_export_actor()))
  with check (id=(select private.staging_export_actor()));
`;
