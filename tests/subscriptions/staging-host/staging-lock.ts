/** Staging-only boot guard. This file is never an activation mechanism. */
export const stagingOrigin = 'https://ovtkhdsvbkvqjbkujrqw.supabase.co';
export const disabledFlags = Object.freeze([
  'SOLAPATH_BILLING_RELEASE_APPROVED',
  'SOLAPATH_PRODUCTION_BILLING_ENABLED',
  'SOLAPATH_PREMIUM_ENFORCEMENT_ENABLED',
  'SOLAPATH_COMMERCIAL_CONTENT_ENFORCEMENT_ENABLED',
] as const);

type Environment = {get(name: string): string | undefined};

/** Pin the actual provider identity before importing any service-role client.
 * The immutable adapter never writes environment variables or project secrets.
 * A later project-secret change cannot activate this staging entrypoint, and
 * only unrelated reads are delegated to the provider's read-only environment.
 */
export function createStagingEnvironment(env: Environment): Readonly<Environment> {
  const read = env.get.bind(env);
  if (read('SUPABASE_URL') !== stagingOrigin) throw new Error('staging_project_mismatch');
  return Object.freeze({
    get(name: string): string | undefined {
      if (disabledFlags.some(flag => flag === name)) return 'false';
      if (name === 'SUPABASE_URL' || name === 'SOLAPATH_BILLING_EXPECTED_PROJECT_URL') return stagingOrigin;
      return read(name);
    },
  });
}
