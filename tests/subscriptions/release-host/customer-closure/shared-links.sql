-- Proposal for a disposable closure test only. No deployment or backfill.
-- A missing owner must not make another member the owner. Keep all other
-- columns and reject new references to a profile that no longer exists.
-- Validation of existing rows is deliberately separate from this proposal.
alter table public.circles alter column owner_profile_id drop not null;
alter table public.encouragements alter column to_profile_id drop not null;
alter table public.circles add constraint closure_circles_profile
 foreign key (owner_profile_id) references public.profiles(id) on delete set null not valid;
alter table public.circle_invitations add constraint closure_circle_invitations_profile
 foreign key (accepted_by_profile_id) references public.profiles(id) on delete set null not valid;
alter table public.church_groups add constraint closure_church_groups_profile
 foreign key (leader_profile_id) references public.profiles(id) on delete set null not valid;
alter table public.accountability_relationships add constraint closure_accountability_relationships_profile
 foreign key (partner_profile_id) references public.profiles(id) on delete set null not valid;
alter table public.encouragements add constraint closure_encouragements_profile
 foreign key (to_profile_id) references public.profiles(id) on delete set null not valid;
