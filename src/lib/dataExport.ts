import { supabase } from '@/lib/supabase';
import { sanitizeUserExport } from '@/lib/dataExportSanitizer';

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
// RLS still applies; no service client, privileged RPC or write is used here.
const USER_TABLES = ['memories', 'prayers', 'walk_reflections', 'ask_conversations',
  'ask_messages', 'reach_people', 'reach_conversations'] as const;
const PROFILE_TABLES = ['sermon_notes', 'legacy_events', 'legacy_life_seasons',
  'legacy_letters', 'legacy_milestones', 'legacy_testimony', 'legacy_scripture_refs',
  'legacy_year_reviews'] as const;
const FAMILY_TABLES = ['family_members', 'family_walks', 'family_prayers'] as const;

export async function exportUserData(profileId: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
  // Version 1 remains reproducible for the bounded Run 17 qualification.
  return collectUserData(profileId, signal, false);
}

export async function exportUserDataWithSharedHouseholds(profileId: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
  return collectUserData(profileId, signal, true);
}

async function collectUserData(profileId: string, signal: AbortSignal | undefined, sharedHouseholds: boolean): Promise<Record<string, unknown>> {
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
    const readTable = async (table: string, column: string, value: string, selection = '*'): Promise<Row[]> => {
      const rows: Row[] = [];
      let expected: number | undefined;
      let lastId = '';
      do {
        checkActive();
        if (++pages > MAX_PAGES) throw new DataExportError();
        const { data: responseData, error, count } = await supabase.from(table)
          .select(selection, { count: 'exact' }).eq(column, value)
          .order('id', { ascending: true }).range(rows.length, rows.length + PAGE_SIZE - 1)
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
              typeof item.id !== 'string' || !UUID.test(item.id) || item.id <= lastId || item[column] !== value) {
            throw new DataExportError();
          }
          lastId = item.id;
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
    // A revoked/changed membership during sequential collection invalidates the
    // entire file, including shared rows already read. RLS still protects every query.
    if (sharedHouseholds && JSON.stringify(await readMemberships()) !== JSON.stringify(memberships)) throw new DataExportError();
    await verifyActor();
    const result = sanitizeUserExport(raw);
    const counts = Object.fromEntries(Object.entries(result)
      .filter(([, value]) => Array.isArray(value)).map(([key, value]) => [key, (value as Row[]).length]));
    return { ...result, export_manifest: {
      schema_version: sharedHouseholds ? 2 : 1, scope: 'listed_account_records', snapshot: 'sequential_reads', table_counts: counts,
      ...(sharedHouseholds ? { household_scope: 'current_owner_or_adult_membership' } : {}),
    } };
  } catch {
    // Never retain provider messages, partial records, account identifiers or credentials.
    throw new DataExportError();
  } finally {
    signal?.removeEventListener('abort', cancel);
    releaseSubscription();
  }
}
