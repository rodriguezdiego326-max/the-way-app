// All service requests in this build terminate in this in-process fixture.
export const owner = '6193edc1-4755-45af-97a4-01011ba076d1';
export const peer = 'b17e9d73-8204-4d38-ade7-2ca81daedb33';
const church = '71d0d1cb-8216-491f-8c19-24e3c16b88eb';
const sessionKey = 'solapath-normal-fixture-session';
const inactive = { data: null, error: { message: 'Unavailable in the offline recovery test' } };
const listeners = new Set();
const timestamp = '2026-12-15T00:00:00Z';
const current = () => {
  const saved = globalThis.localStorage.getItem(sessionKey);
  return saved === null || saved === owner ? owner : saved === peer ? peer : null;
};
const session = () => {
  const id = current();
  return id ? { user: { id }, access_token: 'synthetic', expires_at: 4102444800 } : null;
};

export const isFixtureOwner = () => current() === owner;

export function changeFixtureSession(id) {
  if (id !== owner && id !== peer && id !== null) throw Error('Unknown synthetic session');
  globalThis.localStorage.setItem(sessionKey, id ?? 'signed-out');
  for (const listener of listeners) listener(id ? 'SIGNED_IN' : 'SIGNED_OUT', session());
}

function rows(table) {
  const id = current();
  if (!id) return [];
  if (table === 'profiles') return [{ id, display_name: 'Recovery Test', app_language: 'en',
    preferred_translation: 'WEB', onboarding_completed: true, memory_enabled: false,
    available_time_minutes: 10, theological_depth: 'beginner', ai_processing_consent: false,
    guide_completed_at: timestamp, created_at: timestamp, updated_at: timestamp }];
  if (table === 'church_memberships') return [{ id: church, profile_id: id, church_id: church,
    membership_status: 'visitor', role: 'Visitor', created_at: timestamp }];
  if (table === 'church_profiles') return [{ id: church, name: 'Generated Test Church',
    source: 'manual', city: null, website: null, canonical_church_id: null, user_id: null }];
  return [];
}

function from(table) {
  const filters = [];
  let mutation = false;
  let limit = Infinity;
  const read = () => rows(table).filter(row => filters.every(test => test(row))).slice(0, limit);
  const query = {
    select: () => query,
    order: () => query,
    limit: (count) => { limit = count; return query; },
    eq: (key, value) => { filters.push(row => row[key] === value); return query; },
    in: (key, values) => { filters.push(row => values.includes(row[key])); return query; },
    is: (key, value) => { filters.push(row => (row[key] ?? null) === value); return query; },
    abortSignal: () => query,
    maybeSingle: async () => mutation ? inactive : { data: read()[0] ?? null, error: null },
    single: async () => mutation ? inactive : { data: read()[0] ?? null, error: null },
    then: (resolve, reject) => Promise.resolve(mutation ? inactive : { data: read(), count: read().length, error: null }).then(resolve, reject),
  };
  for (const operation of ['insert', 'update', 'delete', 'upsert']) {
    query[operation] = () => { mutation = true; return query; };
  }
  return query;
}

export const supabase = {
  from,
  auth: {
    getSession: async () => ({ data: { session: session() }, error: null }),
    getUser: async () => ({ data: { user: session()?.user ?? null }, error: null }),
    onAuthStateChange(listener) {
      listeners.add(listener);
      return { data: { subscription: { unsubscribe: () => listeners.delete(listener) } } };
    },
    signOut: async () => { changeFixtureSession(null); return { error: null }; },
    signInWithPassword: async () => inactive,
    signUp: async () => inactive,
    resetPasswordForEmail: async () => inactive,
  },
  rpc: async name => {
    if (name === 'get_app_admin_role') return { data: null, error: null };
    if (name === 'church_choice_details') return { data: [], error: null };
    return inactive;
  },
  storage: { from: () => ({ download: async () => inactive, list: async () => inactive, remove: async () => inactive }) },
  functions: { invoke: async () => inactive },
  channel: () => ({ on() { return this; }, subscribe() { return this; } }),
  removeChannel: async () => 'ok',
};

export function createClient() { return supabase; }
