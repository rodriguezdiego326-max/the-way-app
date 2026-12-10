// Operator-side fixtures for an isolated, empty staging project. The caller
// creates the identities with Auth and performs deletion through the endpoint.
// The SQL claims here exercise the household helpers only during setup.
type Actors = Record<string, string>;
type Row = Record<string, unknown>;
type Query = { unsafe(text: string, params?: string[]): PromiseLike<Row[]> };
type Database = Query & { begin(run: (tx: Query) => Promise<void>): PromiseLike<unknown> };
type Stage = "seed" | "leaver" | "owner" | "sole";
const names = ["owner", "adult", "keeper", "leaver", "sole"] as const;
const homes = [
  ["owner", "adult", "Synthetic transfer"],
  ["keeper", "leaver", "Synthetic stay"],
  ["sole", null, "Synthetic sole"],
] as const;
const ledgerKeys = ["992610180001", "992610180002"];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const prior = new WeakMap<Actors, Map<string, string>>();
const ledgerOwner = new WeakMap<Actors, string>();

function requireMatch(condition: unknown): asserts condition {
  if (!condition) throw new Error("household_fixture_mismatch");
}

function ids(actors: Actors) {
  const values = names.map(key => actors[key]);
  requireMatch(values.every(v => typeof v === "string" && uuid.test(v)) && new Set(values).size === 5);
  return values;
}

async function asActor(tx: Query, actor: string) {
  await tx.unsafe(`select set_config('request.jwt.claim.sub',$1::text,true),
    set_config('request.jwt.claims',json_build_object('sub',$1::text,'role','authenticated','aal','aal1')::text,true)`,
  [actor]);
}

const controls = `
  (select count(*) from billing_candidate.purchase_binding_config where singleton and not enabled)=1
  and (select count(*) from billing_candidate.feature_enforcement_config where singleton and not enabled)=1
  and (select count(*) from billing_candidate.grace_config where singleton and not enabled)=1
  and not exists(select from private.app_admins)
  and not exists(select from billing_candidate.family_adult_eligibility)
  and not exists(select from billing_candidate.adult_review_audit)`;

// This fixed, already-expired observation is a database fixture. 'Production'
// is the only permitted schema literal. No Apple payload or claim is involved.
const observation = `
  o.original_transaction_id=$1 and o.transaction_id=$2 and o.account_id=$3::uuid
  and o.observed_at='2001-01-02 00:00:00+00' and o.signed_at='2001-01-01 00:00:00+00'
  and o.expires_at='2000-12-31 00:00:00+00' and not o.eligible and o.apple_status=5
  and o.product_id='com.rfgforge.solapath.family.monthly' and o.environment='Production'`;

export async function seedHouseholds(sql: Database, actors: Actors): Promise<void> {
  try {
    const keys = ids(actors);
    const snapshots = new Map<string, string>();
    await sql.begin(async tx => {
      const [guard] = await tx.unsafe(`select ${controls}
        and not exists(select from public.family_profiles)
        and not exists(select from billing_candidate.family_seats)
        and not exists(select from billing_candidate.adult_review_requests)
        and not exists(select from billing_candidate.lineages)
        and not exists(select from billing_candidate.transaction_owners)
        and not exists(select from billing_candidate.observations)
        and (select count(*) from public.profiles p join auth.users u on u.id=p.id
          where p.id in ($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::uuid))=5 as ok`, keys);
      requireMatch(guard.ok === true);
      await tx.unsafe("set local role authenticated");
      for (const [owner, adult, label] of homes) {
        await asActor(tx, actors[owner]);
        const [family] = await tx.unsafe("select id from public.create_family_profile($1)", [label]);
        requireMatch(typeof family.id === "string" && uuid.test(family.id));
        await tx.unsafe("insert into public.family_members(family_profile_id,nickname) values($1::uuid,$2)",
          [family.id, label]);
        await tx.unsafe(`insert into public.family_walks(family_profile_id,topic,passage_reference)
          values($1::uuid,$2,'John 1')`, [family.id, label]);
        if (!adult) continue;
        const [invite] = await tx.unsafe("select invite_code from public.create_family_invitation($1::uuid,24)", [family.id]);
        requireMatch(typeof invite.invite_code === "string" && /^[0-9a-f]{32}$/.test(invite.invite_code));
        await asActor(tx, actors[adult]);
        const [joined] = await tx.unsafe("select public.accept_family_invitation($1)->>'status' as outcome", [invite.invite_code]);
        requireMatch(joined.outcome === "joined");
      }
      await tx.unsafe("reset role");
      await tx.unsafe(`insert into billing_candidate.adult_review_requests(membership_id,account_id)
        select id,profile_id from public.family_account_memberships
        where profile_id in ($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::uuid)`, keys);
      await tx.unsafe(`insert into billing_candidate.family_seats
          (family_id,purchaser_id,recipient_id,purchaser_membership_id,recipient_membership_id,state)
        select a.family_profile_id,a.profile_id,b.profile_id,a.id,b.id,'pending'
        from public.family_account_memberships a join public.family_account_memberships b using(family_profile_id)
        where a.role='OWNER' and b.role='ADULT' and
          ((a.profile_id=$1::uuid and b.profile_id=$2::uuid) or (a.profile_id=$3::uuid and b.profile_id=$4::uuid))`,
      keys.slice(0, 4));
      ledgerOwner.set(actors, actors.owner);
      const [stored] = await tx.unsafe(`select billing_candidate.record_observation(
        $1,$3::uuid,$2,'2001-01-02 00:00:00+00','2001-01-01 00:00:00+00',
        'com.rfgforge.solapath.family.monthly',5,'2000-12-31 00:00:00+00',false,'Production') as result`,
      [...ledgerKeys, actors.owner]);
      requireMatch(stored.result === "stored");
      await verify(tx, actors, "seed", snapshots, true);
    });
    prior.set(actors, snapshots);
  } catch {
    throw new Error("household_seed_failed");
  }
}

async function verify(tx: Query, actors: Actors, stage: Stage, snapshots: Map<string, string>, initial = false) {
  const index = ["seed", "leaver", "owner", "sole"].indexOf(stage);
  requireMatch(index >= 0);
  const families = index === 3 ? 2 : 3;
  const memberships = 5 - index;
  const pending = Math.max(2 - index, 0);
  await tx.unsafe("set local timezone to 'UTC'");
  const [guard] = await tx.unsafe(`select ${controls}
    and (select count(*) from billing_candidate.lineages)=1
    and (select count(*) from billing_candidate.transaction_owners)=1
    and (select count(*) from billing_candidate.observations)=1
    and exists(select from billing_candidate.observations o
      join billing_candidate.lineages l using(original_transaction_id,account_id)
      join billing_candidate.transaction_owners t using(original_transaction_id,transaction_id)
      where ${observation})
    and billing_candidate.resolve_purchaser($3::uuid)='free'
    and billing_candidate.resolve_purchaser($4::uuid)='free' as ok,
    (select count(*)::int from public.family_profiles) as families,
    (select count(*)::int from public.family_account_memberships) as memberships,
    (select count(*)::int from public.family_walks) as walks,
    (select count(*)::int from public.family_members) as children,
    (select count(*)::int from public.family_invitations) as invitations,
    (select count(*)::int from billing_candidate.adult_review_requests) as reviews,
    (select count(*)::int from billing_candidate.family_seats) as seats`, [...ledgerKeys, actors.owner, actors.adult]);
  requireMatch(guard.ok === true && guard.families === families && guard.memberships === memberships &&
    guard.walks === families && guard.children === families && guard.invitations === 2 &&
    guard.reviews === memberships && guard.seats === pending);

  // Compare stable fields of every surviving record, including membership
  // incarnation. The Build 148 function changes the owner, role, attribution
  // and update timestamp, so check those relationships explicitly below.
  const rows = await tx.unsafe(`select m.profile_id, m.role, m.invited_by_profile_id,
      f.profile_id as owner_id, f.family_name, i.created_by_profile_id, i.accepted_by_profile_id,
      (i.accepted_at is not null and i.revoked_at is null) as joined,
      encode(sha256(convert_to(jsonb_build_array(
        to_jsonb(f)-'profile_id'-'updated_at', to_jsonb(m)-'role'-'invited_by_profile_id',
        to_jsonb(i)-'created_by_profile_id'-'accepted_by_profile_id', w,c,r,p,q,d
      )::text,'UTF8')),'hex') as fingerprint
    from public.family_account_memberships m
    join public.family_profiles f on f.id=m.family_profile_id
    join public.family_walks w on w.family_profile_id=f.id and w.topic=f.family_name and w.passage_reference='John 1'
    join public.family_members c on c.family_profile_id=f.id and c.nickname=f.family_name
    join billing_candidate.adult_review_requests r on r.membership_id=m.id and r.account_id=m.profile_id and r.state='pending'
    join public.profiles p on p.id=m.profile_id
    join public.prayers q on q.user_id=m.profile_id
    join billing_candidate.daily_usage d on d.account_id=m.profile_id
    left join public.family_invitations i on i.family_profile_id=f.id`);
  requireMatch(rows.length === memberships);
  for (const [owner, adult, label] of homes) {
    if (owner === "sole" && index === 3) continue;
    const transferred = owner === "owner" && index >= 2;
    const left = owner === "keeper" && index >= 1;
    const head = transferred ? actors.adult : actors[owner];
    const people = [head];
    if (adult && !transferred && !left) people.push(actors[adult]);
    for (const person of people) {
      const row = rows.find(r => r.profile_id === person);
      requireMatch(row && row.family_name === label && row.owner_id === head &&
        row.role === (person === head ? "OWNER" : "ADULT") &&
        row.invited_by_profile_id === (person === head ? null : head) &&
        row.joined === Boolean(adult) && row.created_by_profile_id === (adult && !transferred ? head : null) &&
        row.accepted_by_profile_id === (adult && !left ? actors[adult] : null) &&
        typeof row.fingerprint === "string" && /^[a-f0-9]{64}$/.test(row.fingerprint));
      if (initial) snapshots.set(person, row.fingerprint);
      else requireMatch(snapshots.get(person) === row.fingerprint);
    }
  }
  const seats = await tx.unsafe(`select s.purchaser_id,s.recipient_id from billing_candidate.family_seats s
    join public.family_account_memberships a on a.family_profile_id=s.family_id and a.id=s.purchaser_membership_id
      and a.profile_id=s.purchaser_id and a.role='OWNER'
    join public.family_account_memberships b on b.family_profile_id=s.family_id and b.id=s.recipient_membership_id
      and b.profile_id=s.recipient_id and b.role='ADULT'
    where s.state='pending' and s.accepted_at is null and s.revoked_at is null`);
  requireMatch(seats.length === pending);
  if (index < 2) requireMatch(seats.some(s => s.purchaser_id === actors.owner && s.recipient_id === actors.adult));
  if (index < 1) requireMatch(seats.some(s => s.purchaser_id === actors.keeper && s.recipient_id === actors.leaver));
  return { families, memberships, sharedWalks: families, sharedMembers: families, pendingSeats: pending,
    pendingReviews: memberships, survivorFingerprintsMatched: true, inactiveLedgerOwnershipPreserved: true };
}

export async function checkHouseholds(sql: Database, actors: Actors, stage: Stage) {
  try {
    ids(actors);
    const snapshots = prior.get(actors);
    requireMatch(snapshots);
    let result: Awaited<ReturnType<typeof verify>> | undefined;
    await sql.begin(async tx => { result = await verify(tx, actors, stage, snapshots); });
    requireMatch(result);
    return result;
  } catch {
    throw new Error("household_check_failed");
  }
}

// Cleanup is scoped to the specific synthetic observation and the original
// subject, including when the seed transaction rolled back or was interrupted.
export async function cleanupLedger(sql: Database, actors: Actors): Promise<void> {
  const owner = ledgerOwner.get(actors);
  if (!owner) return;
  const params = [...ledgerKeys, owner];
  try {
    await sql.begin(async tx => {
      await tx.unsafe(`delete from billing_candidate.observations o where ${observation}`, params);
      await tx.unsafe(`delete from billing_candidate.transaction_owners t
        where t.original_transaction_id=$1 and t.transaction_id=$2
        and exists(select from billing_candidate.lineages l where l.original_transaction_id=$1 and l.account_id=$3::uuid)`, params);
      await tx.unsafe(`delete from billing_candidate.lineages
        where original_transaction_id=$1 and account_id=$2::uuid`, [ledgerKeys[0], owner]);
    });
    ledgerOwner.delete(actors);
    prior.delete(actors);
  } catch {
    throw new Error("household_ledger_cleanup_failed");
  }
}
