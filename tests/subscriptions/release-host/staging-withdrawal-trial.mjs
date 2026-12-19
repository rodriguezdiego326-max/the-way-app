// Render the rollback-only Staging V2 exercise. Uses no secrets or external calls.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const base=readFileSync(new URL('staging-eligibility-trial.sql',import.meta.url),'utf8');
assert.equal(createHash('sha256').update(base).digest('hex'),'278e3d5d3981a0e72589cf4fff07f136a82d763d16919b86d7e269a7a72b31fa');
const end="  raise exception using errcode='P7142'";
assert.equal(base.split(end).length,2);
const exercise=`
  -- An already accepted seat survives a lapse. Withdrawal ends that consent.
  insert into billing_candidate.adult_review_requests(membership_id,account_id,requested_at,state,reviewed_at)
   values(gm,guest,t-interval '3 days','approved',t-interval '2 days');
  perform set_config('request.jwt.claims',jsonb_build_object('sub',holder,'role','authenticated','session_id',hs)::text,true);
  set local role authenticated;
  if public.withdraw_family_adult_review(gm) is not false then raise exception 'other adult withdrawal'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',guest,'role','authenticated','session_id',gs)::text,true);
  if public.get_my_family_adult_review()->>'state' is distinct from 'expired'
  then raise exception 'missing expired state'; end if;
  if public.withdraw_family_adult_review(gm) is not true then raise exception 'withdrawal refused'; end if;
  if public.get_my_family_adult_review()->>'state' is distinct from 'withdrawn'
  then raise exception 'withdrawal readback'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',guest,'role','authenticated','session_id',gs2)::text,true);
  if public.withdraw_family_adult_review(gm) is not false
  then raise exception 'duplicate withdrawal'; end if;
  if public.request_family_adult_review(gm) is not true then raise exception 'repeat request'; end if;
  if public.get_my_family_adult_review()->>'state' is distinct from 'pending'
  then raise exception 'pending readback'; end if;
  reset role;
  if not exists(select from billing_candidate.family_seats s where s.invitation_id=seat and s.state='revoked')
   or exists(select from billing_candidate.family_adult_eligibility where membership_id=gm)
  then raise exception 'prior consent survived'; end if;
  -- Simulate a decision only for the synthetic membership. No administrator promotion.
  update billing_candidate.adult_review_requests set state='approved',reviewed_at=clock_timestamp()
    where membership_id=gm and account_id=guest and state='pending';
  if not found then raise exception 'missing pending review'; end if;
  insert into billing_candidate.family_adult_eligibility(membership_id,account_id,verified_at,expires_at)
    values(gm,guest,t,t+interval '1 day');
  if billing_candidate.accept_family_seat(guest,seat) is not false
    or billing_candidate.resolve_shared_family(guest) is not null
    or public.billing_reserve_session_ask(guest,gs,false,true) is distinct from 'upgrade_required'
  then raise exception 'old invitation reactivated'; end if;
  fresh:=billing_candidate.invite_family_seat(holder,house,guest);
  if fresh is null or fresh=seat or billing_candidate.resolve_shared_family(guest) is not null
  then raise exception 'unexpected replacement state'; end if;
  if billing_candidate.accept_family_seat(guest,fresh) is not true
  then raise exception 'replacement consent'; end if;
  a:=public.billing_session_ask_allowance(guest,gs,false);
  if a->>'remaining' is distinct from '44' or a->>'tier' is distinct from 'personal_plus'
    or public.billing_session_ask_allowance(guest,gs2,false) is distinct from a
    or public.billing_session_ask_allowance(holder,hs,false)->>'remaining' is distinct from '50'
  then raise exception 'wrong balance after fresh consent'; end if;
  report:=report||'{"expired_withdrawal":true,"cross_account_denied":true,"second_login":true,"old_seat_retired":true,"fresh_acceptance":true,"retained_44_of_50":true,"purchaser_50_of_50":true}';
`;
export const query=base.replace('seat uuid;', 'seat uuid; fresh uuid;')
 .replace('  insert into auth.users(id)',`  if exists(select from pg_trigger where not tgisinternal and tgrelid in
   ('billing_candidate.adult_review_requests'::regclass,'billing_candidate.family_seats'::regclass))
   then raise exception 'unexpected review trigger'; end if;
  insert into auth.users(id)`)
 .replace(end,exercise+end)
 .replace(" then raise exception 'baseline not restored'",`  or exists(select from billing_candidate.adult_review_requests where membership_id=gm)
  or exists(select from billing_candidate.family_seats where family_id=house)
 then raise exception 'baseline not restored'`);
assert.ok(query.trim().endsWith('rollback;'));
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)process.stdout.write(query);
