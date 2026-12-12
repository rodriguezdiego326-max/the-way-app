// Synthetic local PostgreSQL fixture only. GUCs stand in for verified Auth claims;
// this is not bearer verification, a hosted seed, or a live qualification runner.
import assert from 'node:assert/strict';
import {id, ownership, TABLES} from '../data-export-fixture.mjs';

export const actors = [id(1), id(2), id(3)];
export const session = actor => id(100 + actors.indexOf(actor));
const names = [...TABLES, 'walks', 'church_profiles', 'sermons'];
export const recordId = (table, actor) => id(10_000 + names.indexOf(table) * 10 + actors.indexOf(actor));
export const CANARY = 'A17_SQL_PRIVATE_SYNTHETIC_CANARY';
export const instant = '2026-12-11T12:00:00.000Z';

export async function insert(tx, table, row) {
  assert.ok(names.includes(table));
  const columns = Object.keys(row);
  assert.ok(columns.every(x => /^[a-z_]+$/.test(x)));
  await tx.query(`INSERT INTO public.${table} (${columns.join(',')}) VALUES (${columns.map((_, i) => '$' + (i + 1)).join(',')})`,
    Object.values(row).map(v => v !== null && typeof v === 'object' ? JSON.stringify(v) : v));
}

export async function seedExportFixture(db) {
  // Provider functions are replaced ONLY in this in-memory test database.
  await db.exec(`CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;`);
  const seeded = Object.fromEntries(actors.map(a => [a, {}]));
  await db.transaction(async tx => {
    for (const actor of actors) {
      const label = String.fromCharCode(65 + actors.indexOf(actor)), records = seeded[actor];
      await tx.query('INSERT INTO auth.users(id) VALUES($1)', [actor]);
      await tx.query("INSERT INTO auth.sessions(id,user_id,not_after) VALUES($1,$2,statement_timestamp()+interval '1 hour')", [session(actor), actor]);
      const add = async (table, patch = {}) => {
        const column = ownership[table] ?? 'user_id';
        const row = {id: recordId(table, actor), [column]: column === 'family_profile_id' ? recordId('family_profiles', actor) : actor, ...patch};
        await insert(tx, table, row);
        records[table] ??= []; records[table].push(row);
      };
      await add('profiles', {id: actor, display_name: 'SYNTHETIC_' + label, app_language: label === 'B' ? 'es' : 'en', guide_completed_at: instant});
      if (label !== 'C') {
        await add('family_profiles', {family_name: 'SYNTHETIC_' + label});
        await tx.query("INSERT INTO public.family_account_memberships(family_profile_id,profile_id,role) VALUES($1,$2,'OWNER')", [recordId('family_profiles', actor), actor]);
        await add('family_members', {nickname: 'SYNTHETIC_' + label});
        await add('family_walks', {topic: 'SYNTHETIC_' + label, passage_reference: 'Psalm 23'});
        await add('family_prayers', {title: 'SYNTHETIC_' + label});
      }
      await add('walks', {passage_reference: 'Psalm 23'});
      await add('church_profiles', {name: 'SYNTHETIC_' + label});
      await add('sermons', {date: '2026-12-11', passage: 'Psalm 23', church_id: recordId('church_profiles', actor)});
      for (let i = 0; i < (label === 'A' ? 1005 : 1); i++) {
        await add('memories', {id: id(100_000 + actors.indexOf(actor) * 10_000 + i), category: 'life_event', content: 'SYNTHETIC_' + label + '_' + i});
      }
      await add('prayers', {title: 'SYNTHETIC_' + label});
      await add('walk_reflections', {walk_id: recordId('walks', actor), body: 'SYNTHETIC_' + label,
        ai_response: {answer_summary: 'SYNTHETIC_' + label, private_context: CANARY}});
      await add('ask_conversations', {title: 'SYNTHETIC_' + label});
      await add('ask_messages', {conversation_id: recordId('ask_conversations', actor), role: 'assistant', body: 'SYNTHETIC_' + label,
        structured_payload: {answer_summary: 'SYNTHETIC_' + label, internal_payload: CANARY}});
      await add('reach_people', {nickname: 'SYNTHETIC_' + label});
      await add('reach_conversations', {reach_person_id: recordId('reach_people', actor), user_reflection: 'SYNTHETIC_' + label});
      await add('sermon_notes', {sermon_id: recordId('sermons', actor), notes: 'SYNTHETIC_' + label});
      await add('legacy_events', {event_type: 'custom', title: 'SYNTHETIC_' + label});
      await add('legacy_life_seasons', {title: 'SYNTHETIC_' + label});
      await add('legacy_letters', {body: 'SYNTHETIC_' + label});
      await add('legacy_milestones', {title: 'SYNTHETIC_' + label});
      await add('legacy_testimony', {before_christ: 'SYNTHETIC_' + label});
      await add('legacy_scripture_refs', {passage_reference: 'Psalm 23', book: 'Psalms'});
      await add('legacy_year_reviews', {year: 2026, records_used: [{type: 'memory', title: 'SYNTHETIC_' + label, private_context: CANARY}]});
    }
    await tx.query("INSERT INTO public.family_account_memberships(family_profile_id,profile_id,role) VALUES($1,$2,'ADULT')", [recordId('family_profiles', actors[0]), actors[2]]);
  });
  return seeded;
}

export async function asActor(db, actor, work, {role = 'authenticated', claims = {session_id: session(actor)}} = {}) {
  assert.ok(['anon', 'authenticated', 'service_role'].includes(role));
  return db.transaction(async tx => {
    await tx.exec('SET LOCAL ROLE ' + role);
    await tx.query("SELECT set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)", [actor ?? '', JSON.stringify(claims)]);
    return work(tx);
  });
}

export function sqlExportAdapter(db, actor, {pageCap = 37, claims = {session_id: session(actor)}, failTable} = {}) {
  const state = {queries: [], authReads: 0, subscriptions: 0, unsubscriptions: 0};
  const api = {auth: {
    // A synthetic identity confirmation only; database RLS/session checks are real SQL.
    async getUser() { state.authReads++; return {data: {user: {id: actor}}, error: null}; },
    onAuthStateChange() { state.subscriptions++; return {data: {subscription: {unsubscribe() { state.unsubscriptions++; }}}}; },
  }, from(table) {
    const column = table === 'family_account_memberships' ? 'profile_id' : ownership[table];
    assert.ok(column);
    const q = {table};
    return {
      select(columns, options) { assert.equal(columns, table === 'family_account_memberships' ? 'id,profile_id,family_profile_id,role' : '*'); assert.deepEqual(options, {count: 'exact'}); q.selection = columns; return this; },
      eq(field, value) { assert.ok(field === column || (table === 'family_profiles' && field === 'id')); q.column = field; q.value = value; return this; },
      order(column, options) { assert.equal(column, 'id'); assert.deepEqual(options, {ascending: true}); return this; },
      range(from, to) { assert.equal(to - from, 249); q.from = from; q.limit = Math.min(to - from + 1, pageCap); return this; },
      async abortSignal(signal) {
        assert.ok(signal instanceof AbortSignal); assert.equal(signal.aborted, false); state.queries.push({...q});
        if (table === failTable) return {data: null, count: null, error: {message: CANARY}};
        try {
          return await asActor(db, actor, async tx => {
            const {rows: [count]} = await tx.query(`SELECT count(*)::int AS n FROM public.${table} WHERE ${q.column}=$1`, [q.value]);
            const {rows} = await tx.query(`SELECT to_jsonb(r) AS row FROM (SELECT ${q.selection} FROM public.${table} WHERE ${q.column}=$1 ORDER BY id LIMIT $2 OFFSET $3) r`, [q.value, q.limit, q.from]);
            return {data: rows.map(r => r.row), count: count.n, error: null};
          }, {claims});
        } catch { return {data: null, count: null, error: {message: CANARY}}; }
      },
    };
  }};
  globalThis.__exportApi = api;
  return state;
}
