// Separate staging export candidate. Never imported by the ordinary application.
import { PERSONAL_EXPORT_SPECS, personalExportSelection } from '@/lib/dataExportPersonal';
export const ORIGIN = 'https://axlfbhiedcrefyffmfvs.supabase.co';
export const LABELS = ['A', 'B', 'C'] as const;
type Label = typeof LABELS[number];
export interface Configuration { publishableKey: string; actorIds: Record<Label, string>; sourceCommit: string }
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// Only envelope names belong here; the qualified collector validates every field.
const billingCategories = ['billing_adult_review_requests', 'billing_adult_review_audit', 'billing_adult_eligibility',
  'billing_daily_usage', 'billing_family_seats', 'billing_purchase_lineages', 'billing_transaction_ownership',
  'billing_observations', 'billing_grace_evidence', 'billing_notifications', 'billing_notification_reviews', 'billing_refresh_jobs'];
const communityCategories = ['community_app_roles', 'community_church_profiles', 'community_circles',
  'community_family_memberships', 'community_family_invitations', 'community_sermons'];
export const emailFor = (label: Label) => `solapath-qualification-v2-a17-${label.toLowerCase()}@example.invalid`;
function deny(): never { throw new Error('staging_export_request_denied'); }
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
export function validateConfiguration(c: Configuration): void {
  if (!c || !/^sb_publishable_[A-Za-z0-9_-]{12,300}$/.test(c.publishableKey) ||
      !/^[0-9a-f]{40}$/.test(c.sourceCommit) || !object(c.actorIds) ||
      Object.keys(c.actorIds).sort().join() !== 'A,B,C' ||
      !LABELS.every(a => uuid.test(c.actorIds[a])) || new Set(Object.values(c.actorIds)).size !== 3) deny();
}
const original: Record<string, string> = {
  profiles: 'id', memories: 'user_id', prayers: 'user_id', walk_reflections: 'user_id',
  ask_conversations: 'user_id', ask_messages: 'user_id', reach_people: 'user_id', reach_conversations: 'user_id',
  sermon_notes: 'profile_id', legacy_events: 'profile_id', legacy_life_seasons: 'profile_id', legacy_letters: 'profile_id',
  legacy_milestones: 'profile_id', legacy_testimony: 'profile_id', legacy_scripture_refs: 'profile_id', legacy_year_reviews: 'profile_id',
  family_profiles: 'id', family_members: 'family_profile_id', family_walks: 'family_profile_id', family_prayers: 'family_profile_id',
  family_account_memberships: 'profile_id',
};
export function createExportTransport(config: Configuration, send: typeof fetch, now = Date.now): typeof fetch {
  validateConfiguration(config);
  // Capture immutable configuration; credentials and bearer remain closure-local.
  const key = config.publishableKey, actors = { ...config.actorIds };
  let token = '', actor = '', expiry = 0, verified = false, busy = false, requests = 0, attempts = 0;
  let households = new Set<string>();
  const clear = () => { token = ''; actor = ''; expiry = 0; verified = false; households = new Set(); };
  const readJson = async (response: Response, max: number) => {
    if (!response.body || !/^application\/json\b/i.test(response.headers.get('content-type') ?? '')) deny();
    const reader = response.body!.getReader(); const chunks: Uint8Array[] = []; let size = 0;
    try { for (;;) { const { done, value } = await reader.read(); if (done) break;
      size += value.length; if (size > max) deny(); chunks.push(value);
    } } finally { await reader.cancel().catch(() => undefined); }
    const joined = new Uint8Array(size); let offset = 0;
    for (const chunk of chunks) { joined.set(chunk, offset); offset += chunk.length; }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(joined)) as unknown;
  };
  return async (input, init) => {
    try {
      const req = new Request(input, init), u = new URL(req.url);
      if (u.origin !== ORIGIN || u.username || u.password || u.hash || req.signal.aborted) deny();
      if (req.headers.get('apikey') !== key) deny();
      const login = req.method === 'POST' && u.pathname === '/auth/v1/token' && u.search === '?grant_type=password';
      const logout = req.method === 'POST' && u.pathname === '/auth/v1/logout' && u.search === '?scope=local';
      const user = req.method === 'GET' && u.pathname === '/auth/v1/user' && !u.search;
      const push = req.method === 'POST' && u.pathname === '/rest/v1/rpc/export_my_push_records_v1' && !u.search;
      const billing = req.method === 'POST' && u.pathname === '/rest/v1/rpc/export_my_billing_records_v1' && !u.search;
      const community = req.method === 'POST' && u.pathname === '/rest/v1/rpc/export_my_community_records_v1' && !u.search;
      const formerHousehold = req.method === 'POST' && u.pathname === '/rest/v1/rpc/export_my_former_household_invitations_v1' && !u.search;
      const preferences = req.method === 'POST' && u.pathname === '/rest/v1/rpc/export_my_communication_preferences_v1' && !u.search;
      const emailHistory = req.method === 'POST' && u.pathname === '/rest/v1/rpc/export_my_communication_email_history_v1' && !u.search;
      let table = '', label: Label | undefined;
      if (login) {
        if (busy || token || ++attempts > 5 || req.headers.get('authorization') !== 'Bearer ' + key) deny();
        const b: unknown = await req.clone().json();
        if (!object(b) || Object.keys(b).some(k => !['email', 'password', 'gotrue_meta_security'].includes(k)) ||
            typeof b.password !== 'string' || b.password.length < 20 || b.password.length > 256 || /[\r\n\0]/.test(b.password) ||
            (b.gotrue_meta_security !== undefined && (!object(b.gotrue_meta_security) || Object.keys(b.gotrue_meta_security).length))) deny();
        label = LABELS.find(a => emailFor(a) === b.email); if (!label) deny();
      } else {
        if (!token || req.headers.get('authorization') !== 'Bearer ' + token || (!logout && now() >= expiry)) deny();
        if (logout) { if (await req.clone().text()) deny(); }
        else if (push || billing || community || formerHousehold || preferences || emailHistory) {
          if (!verified || ![null, 'public'].includes(req.headers.get('content-profile')) ||
              ![null, 'public'].includes(req.headers.get('accept-profile'))) deny();
          const body: unknown = await req.clone().json();
          if (!object(body) || Object.keys(body).length) deny();
        } else if (!user) {
          if (!verified || req.method !== 'GET' || !u.pathname.startsWith('/rest/v1/')) deny();
          table = u.pathname.slice('/rest/v1/'.length);
          const spec = PERSONAL_EXPORT_SPECS[table];
          const owner = spec?.owner ?? original[table], order = spec?.key ?? 'id';
          if (!owner) deny();
          const expected = table === 'family_account_memberships' ? 'id,profile_id,family_profile_id,role' : spec ? personalExportSelection(spec) : '*';
          const keys = [...u.searchParams.keys()];
          if (keys.length !== 5 || new Set(keys).size !== 5 || keys.some(k => !['select', 'order', 'offset', 'limit', owner].includes(k)) ||
              u.searchParams.get('select') !== expected || u.searchParams.get('order') !== order + '.asc' ||
              !/^(0|[1-9]\d{0,4})$/.test(u.searchParams.get('offset') ?? '') || Number(u.searchParams.get('offset')) > 50000 ||
              u.searchParams.get('limit') !== '250' || req.headers.get('prefer') !== 'count=exact' ||
              ![null, 'public'].includes(req.headers.get('accept-profile'))) deny();
          const value = u.searchParams.get(owner);
          if (owner === 'family_profile_id' || table === 'family_profiles') {
            if (!value?.startsWith('eq.') || !households.has(value.slice(3))) deny();
          } else if (value !== 'eq.' + actor) deny();
        }
      }
      if (!logout && ++requests > 2000) deny();
      // Serialize requests so a delayed response cannot reauthorize an old session.
      if (busy) deny(); busy = true;
      try {
        const response = await send(new Request(req, { redirect: 'error', credentials: 'omit',
          signal: AbortSignal.any([req.signal, AbortSignal.timeout(20000)]) }));
        if (response.redirected || (response.url && response.url !== req.url)) deny();
        if (!response.ok) {
          // Discard raw provider diagnostics; no provider text reaches UI/logging.
          await response.body?.cancel();
          if (user && [401, 403].includes(response.status)) verified = false;
          return new Response('{"message":"staging_export_request_failed"}', { status: 400, headers: { 'content-type': 'application/json' } });
        }
        if (logout) { if (![200, 204].includes(response.status)) deny(); await response.body?.cancel(); clear(); return new Response(null, { status: 204 }); }
        const data = await readJson(response, preferences || emailHistory ? 16384 : login || user ? 65536 : 26 * 1024 * 1024);
        if (login) {
          if (response.status !== 200 || !object(data) || typeof data.access_token !== 'string' || data.access_token.length > 16384 ||
              !object(data.user) || data.user.id !== actors[label!] || data.user.email !== emailFor(label!)) deny();
          const pieces = data.access_token.split('.'); if (pieces.length !== 3) deny();
          const decode = (s: string): unknown => JSON.parse(atob(s.replace(/-/g, '+').replace(/_/g, '/')));
          const head = decode(pieces[0]), claims = decode(pieces[1]);
          if (!object(head) || !['ES256', 'RS256'].includes(String(head.alg)) || !object(claims) ||
              claims.sub !== actors[label!] || claims.iss !== ORIGIN + '/auth/v1' || claims.role !== 'authenticated' || claims.aud !== 'authenticated' ||
              typeof claims.session_id !== 'string' || !uuid.test(claims.session_id) || !Number.isSafeInteger(claims.exp) ||
              (claims.exp as number) * 1000 <= now()) deny();
          // Claims are only a local restriction; Auth getUser must verify the bearer.
          token = data.access_token; actor = actors[label!]; expiry = (claims.exp as number) * 1000;
          // No genuine refresh token is retained or returned to the SDK.
          return new Response(JSON.stringify({ access_token: token, refresh_token: 'REFRESH_DISABLED', token_type: 'bearer',
            expires_in: Math.floor((expiry - now()) / 1000), expires_at: claims.exp,
            user: { id: actor, email: emailFor(label!) } }), { headers: { 'content-type': 'application/json' } });
        }
        if (user) {
          if (response.status !== 200 || !object(data) || data.id !== actor || data.email !== emailFor(LABELS.find(a => actors[a] === actor)!)) deny();
          verified = true;
          return new Response(JSON.stringify({ id: actor, email: data.email }), { headers: { 'content-type': 'application/json' } });
        }
        if (emailHistory) {
          const names = ['communication_email_enrollments', 'communication_email_unsubscribe_tests'];
          if (response.status !== 200 || !object(data) || data.schema_version !== 1 ||
              Object.keys(data).sort().join() !== [...names, 'schema_version'].sort().join() ||
              names.some(name => !Array.isArray(data[name]) || data[name].length > 1)) deny();
          return new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } });
        }
        if (preferences) {
          if (response.status !== 200 || !object(data) || data.schema_version !== 1 ||
              Object.keys(data).sort().join() !== 'communication_preferences,schema_version' ||
              !Array.isArray(data.communication_preferences) || data.communication_preferences.length > 3) deny();
          return new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } });
        }
        if (community || formerHousehold) {
          const categories = formerHousehold ? ['former_household_invitation_history'] : communityCategories;
          if (response.status !== 200 || !object(data) || data.schema_version !== 1 || data.profile_id !== actor ||
              Object.keys(data).sort().join() !== [...categories, 'profile_id', 'schema_version', 'scope_memberships', 'table_counts'].sort().join() ||
              !object(data.table_counts) || Object.keys(data.table_counts).sort().join() !== [...categories].sort().join() ||
              !Array.isArray(data.scope_memberships) || data.scope_memberships.length > 1) deny();
          for (const membership of data.scope_memberships) {
            if (!object(membership) || Object.keys(membership).sort().join() !== 'family_profile_id,id,role' ||
                typeof membership.id !== 'string' || !uuid.test(membership.id) ||
                typeof membership.family_profile_id !== 'string' || !households.has(membership.family_profile_id) ||
                !['OWNER', 'ADULT'].includes(String(membership.role))) deny();
          }
          let total = 0;
          for (const category of categories) {
            const rows = data[category], count = data.table_counts[category];
            if (!Array.isArray(rows) || !Number.isSafeInteger(count) || count !== rows.length) deny();
            total += (rows as unknown[]).length;
            if (total > 50000) deny();
          }
          // The unchanged hosted-qualified collector checks every field, binds
          // the exact membership, and rechecks authority before completing the file.
          return new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } });
        }
        if (billing) {
          if (response.status !== 200 || !object(data) || data.schema_version !== 1 || data.profile_id !== actor ||
              Object.keys(data).sort().join() !== [...billingCategories, 'profile_id', 'schema_version', 'table_counts'].sort().join() ||
              !object(data.table_counts) || Object.keys(data.table_counts).sort().join() !== [...billingCategories].sort().join()) deny();
          let total = 0;
          for (const category of billingCategories) {
            const rows = data[category], count = data.table_counts[category];
            if (!Array.isArray(rows) || !Number.isSafeInteger(count) || count !== rows.length) deny();
            total += (rows as unknown[]).length;
            if (total > 50000) deny();
          }
          return new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } });
        }
        if (push) {
          // The qualified collector validates every projected field. This transport
          // also binds the response to the verified session before it reaches it.
          if (response.status !== 200 || !object(data) || data.schema_version !== 1 || data.profile_id !== actor ||
              Object.keys(data).sort().join() !== 'profile_id,push_deliveries,push_devices,schema_version,table_counts' ||
              !object(data.table_counts) || Object.keys(data.table_counts).sort().join() !== 'push_deliveries,push_devices' ||
              !Array.isArray(data.push_devices) || !Array.isArray(data.push_deliveries) ||
              data.table_counts.push_devices !== data.push_devices.length || data.table_counts.push_deliveries !== data.push_deliveries.length ||
              data.push_devices.length + data.push_deliveries.length > 50000) deny();
          return new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } });
        }
        if (!Array.isArray(data) || data.length > 250 || ![200, 206].includes(response.status)) deny();
        const range = response.headers.get('content-range'); if (!range || !/^(\*|\d+-\d+)\/\d+$/.test(range)) deny();
        if (table === 'family_account_memberships') {
          // Collector requests all pages; this fixture has at most one membership.
          // A missing membership immediately removes previously learned access.
          if (u.searchParams.get('offset') === '0') households.clear();
          for (const row of data) {
            if (!object(row) || row.profile_id !== actor || typeof row.family_profile_id !== 'string' ||
                !uuid.test(row.family_profile_id) || !['OWNER', 'ADULT'].includes(String(row.role))) deny();
            households.add(row.family_profile_id);
          }
        }
        return new Response(JSON.stringify(data), { status: response.status, headers: { 'content-type': 'application/json', 'content-range': range } });
      } finally { busy = false; }
    } catch { deny(); }
  };
}
