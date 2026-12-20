import { supabase } from '@/lib/supabase';
import { sanitizeUserExport } from '@/lib/dataExportSanitizer';
import { PERSONAL_EXPORT_SPECS, personalExportSelection, sanitizePersonalExport } from '@/lib/dataExportPersonal';
import { collectPushExport } from '@/lib/dataExportPush';

type Row = Record<string, unknown>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PAGE_SIZE = 250;
const MAX_ROWS = 50_000;
const MAX_BYTES = 25 * 1024 * 1024;
const MAX_PAGES = 1_000;

export class DataExportError extends Error {
  constructor() { super('data_export_unavailable'); }
}

// This is the existing export's bounded scope, not an all-account-data inventory.
// Family children are scoped through households owned by this profile. Database
// RLS still applies. Versions 1–3 use ordinary reads only; version 4 adds a
// read-only requester projection RPC, without a service client or writes.
const USER_TABLES = ['memories', 'prayers', 'walk_reflections', 'ask_conversations',
  'ask_messages', 'reach_people', 'reach_conversations'] as const;
const PROFILE_TABLES = ['sermon_notes', 'legacy_events', 'legacy_life_seasons',
  'legacy_letters', 'legacy_milestones', 'legacy_testimony', 'legacy_scripture_refs',
  'legacy_year_reviews'] as const;
const FAMILY_TABLES = ['family_members', 'family_walks', 'family_prayers'] as const;

export async function exportUserData(profileId: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
  // Version 1 remains reproducible for the bounded Run 17 qualification.
  return collectUserData(profileId, signal, 1);
}

export async function exportUserDataWithSharedHouseholds(profileId: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
  return collectUserData(profileId, signal, 2);
}

export async function exportPersonalAccountData(profileId: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
  return collectUserData(profileId, signal, 3);
}

// Opt-in candidate; existing application and Build 296 entry points stay on v3.
export async function exportAccountDataWithPush(profileId: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
  return collectUserData(profileId, signal, 4);
}

async function collectUserData(profileId: string, signal: AbortSignal | undefined, version: 1 | 2 | 3 | 4): Promise<Record<string, unknown>> {
  const sharedHouseholds = version >= 2;
  const controller = new AbortController();
  let unsubscribe: (() => void) | undefined;
  const releaseSubscription = () => {
    const close = unsubscribe;
    unsubscribe = undefined;
    try { close?.(); } catch { /* Cleanup must not expose adapter errors. */ }
  };
  const cancel = () => { controller.abort(); releaseSubscription(); };
  try {
    if (!UUID.test(profileId) || signal?.aborted) throw new DataExportError();
    signal?.addEventListener('abort', cancel, { once: true });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user.id !== profileId) cancel();
    });
    unsubscribe = () => subscription.unsubscribe();
    if (controller.signal.aborted) releaseSubscription();
    const checkActive = () => {
      if (controller.signal.aborted) throw new DataExportError();
    };
    const verifyActor = async () => {
      checkActive();
      const { data, error } = await supabase.auth.getUser();
      checkActive();
      if (error || data?.user?.id !== profileId) throw new DataExportError();
    };
    await verifyActor();

    let totalRows = 0, totalBytes = 0, pages = 0;
    const readTable = async (table: string, column: string, value: string, selection = '*', orderKey = 'id'): Promise<Row[]> => {
      const rows: Row[] = [];
      let expected: number | undefined;
      let lastId = '';
      do {
        checkActive();
        if (++pages > MAX_PAGES) throw new DataExportError();
        const { data: responseData, error, count } = await supabase.from(table)
          .select(selection, { count: 'exact' }).eq(column, value)
          .order(orderKey, { ascending: true }).range(rows.length, rows.length + PAGE_SIZE - 1)
          .abortSignal(controller.signal);
        // Dynamic projections are an untrusted response boundary; validate the
        // returned value instead of relying on the client's select-string types.
        const data: unknown = responseData;
        checkActive();
        if (error || !Array.isArray(data) || data.length > PAGE_SIZE ||
            typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0 ||
            count > MAX_ROWS - totalRows + rows.length || (expected !== undefined && count !== expected)) {
          throw new DataExportError();
        }
        expected = count;
        if (rows.length + data.length > expected || (data.length === 0 && rows.length < expected)) {
          throw new DataExportError();
        }
        for (const item of data) {
          if (!item || typeof item !== 'object' || Array.isArray(item) ||
              typeof item[orderKey] !== 'string' || !UUID.test(item[orderKey]) || item[orderKey] <= lastId || item[column] !== value) {
            throw new DataExportError();
          }
          lastId = item[orderKey];
          totalBytes += new TextEncoder().encode(JSON.stringify(item)).length;
          if (++totalRows > MAX_ROWS || totalBytes > MAX_BYTES) throw new DataExportError();
          rows.push(item);
        }
      } while (rows.length < expected);
      return rows;
    };

    const raw: Record<string, unknown> = { exported_at: new Date().toISOString() };
    const profile = await readTable('profiles', 'id', profileId);
    if (profile.length !== 1) throw new DataExportError();
    raw.profile = profile;
    for (const table of USER_TABLES) raw[table] = await readTable(table, 'user_id', profileId);
    if (version === 4) {
      // A new chat can arrive between sequential reads, including on a
      // later message page. Retry the whole download instead of dropping
      // messages or returning a file that cannot reconstruct their chats.
      // Archived conversations remain valid parents.
      const chats = new Set((raw.ask_conversations as Row[]).map(row => row.id));
      for (const row of raw.ask_messages as Row[]) {
        if (typeof row.conversation_id !== 'string' || !chats.has(row.conversation_id)) {
          throw new DataExportError();
        }
      }
    }
    const readMemberships = async () => {
      // Read only this account's membership. Do not export the membership roster,
      // invitations, inviter identity or another adult's personal records.
      const memberships = await readTable('family_account_memberships', 'profile_id', profileId, 'id,profile_id,family_profile_id,role');
      const householdIds = new Set<string>();
      for (const membership of memberships) {
        if (typeof membership.family_profile_id !== 'string' || !UUID.test(membership.family_profile_id) ||
            !['OWNER', 'ADULT'].includes(membership.role as string) || householdIds.has(membership.family_profile_id)) {
          throw new DataExportError();
        }
        householdIds.add(membership.family_profile_id);
      }
      return memberships.map(({ id, family_profile_id, role }) => ({ id, family_profile_id, role }));
    };
    const memberships = sharedHouseholds ? await readMemberships() : [];
    const families = sharedHouseholds ? [] : await readTable('family_profiles', 'profile_id', profileId);
    for (const membership of memberships) {
      const household = await readTable('family_profiles', 'id', membership.family_profile_id as string);
      if (household.length !== 1 || typeof household[0].profile_id !== 'string' || !UUID.test(household[0].profile_id) ||
          (membership.role === 'OWNER') !== (household[0].profile_id === profileId)) throw new DataExportError();
      families.push(household[0]);
    }
    families.sort((a, b) => (a.id as string).localeCompare(b.id as string));
    raw.family_profiles = families;
    for (const table of FAMILY_TABLES) {
      const rows: Row[] = [];
      for (const family of families) rows.push(...await readTable(table, 'family_profile_id', family.id as string));
      raw[table] = rows;
    }
    for (const table of PROFILE_TABLES) raw[table] = await readTable(table, 'profile_id', profileId);
    if (version >= 3) {
      for (const [table, spec] of Object.entries(PERSONAL_EXPORT_SPECS)) {
        const rows: Row[] = [];
        const owners = spec.owner === 'family_profile_id' ? families.map(f => f.id as string) : [profileId];
        for (const owner of owners) rows.push(...await readTable(table, spec.owner, owner, personalExportSelection(spec), spec.key));
        raw[table] = rows;
      }
      // A child row cannot silently point into another account's parent records.
      for (const [table, spec] of Object.entries(PERSONAL_EXPORT_SPECS)) {
        if (!spec.parent) continue;
        const [foreignKey, parentTable, parentKey] = spec.parent;
        const parents = new Set((raw[parentTable] as Row[]).map(row => row[parentKey]));
        if ((raw[table] as Row[]).some(row => typeof row[foreignKey] !== 'string' || !parents.has(row[foreignKey]))) throw new DataExportError();
      }
    }
    const push = version === 4 ? await collectPushExport(profileId, controller.signal, MAX_ROWS - totalRows, MAX_BYTES - totalBytes) : undefined;
    if (push) { totalRows += push.rows; totalBytes += push.bytes; }
    // A revoked/changed membership during sequential collection invalidates the
    // entire file, including shared rows already read. RLS still protects every query.
    if (sharedHouseholds && JSON.stringify(await readMemberships()) !== JSON.stringify(memberships)) throw new DataExportError();
    await verifyActor();
    const result = sanitizeUserExport(raw);
    if (version >= 3) for (const table of Object.keys(PERSONAL_EXPORT_SPECS)) result[table] = sanitizePersonalExport(table, raw[table] as Row[]);
    if (push) Object.assign(result, push.records);
    const counts = Object.fromEntries(Object.entries(result)
      .filter(([, value]) => Array.isArray(value)).map(([key, value]) => [key, (value as Row[]).length]));
    return { ...result, export_manifest: {
      schema_version: version, scope: 'listed_account_records', snapshot: 'sequential_reads', table_counts: counts,
      ...(sharedHouseholds ? { household_scope: 'current_owner_or_adult_membership' } : {}),
      ...(version >= 3 ? { personal_scope: 'reviewed_personal_records_v1' } : {}),
      ...(version === 4 ? { push_scope: 'requester_registration_and_delivery_v1' } : {}),
    } };
  } catch {
    // Never retain provider messages, partial records, account identifiers or credentials.
    throw new DataExportError();
  } finally {
    signal?.removeEventListener('abort', cancel);
    releaseSubscription();
  }
}
