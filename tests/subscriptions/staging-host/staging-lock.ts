/** Staging-only boot guard. This file is never an activation mechanism. */
export const stagingOrigin = 'https://ovtkhdsvbkvqjbkujrqw.supabase.co';
export const disabledFlags = [
  'SOLAPATH_BILLING_RELEASE_APPROVED',
  'SOLAPATH_PRODUCTION_BILLING_ENABLED',
  'SOLAPATH_PREMIUM_ENFORCEMENT_ENABLED',
  'SOLAPATH_COMMERCIAL_CONTENT_ENFORCEMENT_ENABLED',
] as const;

type Environment = {get(name: string): string | undefined; set(name: string, value: string): void};

/** Pin the actual provider identity before importing any service-role client.
 * Explicit OFF values are process-local; this does not edit project secrets.
 * A later project-secret change cannot activate this staging entrypoint.
 */
export function lockStagingEnvironment(env: Environment): void {
  if (env.get('SUPABASE_URL') !== stagingOrigin) throw new Error('staging_project_mismatch');
  for (const flag of disabledFlags) env.set(flag, 'false');
  env.set('SOLAPATH_BILLING_EXPECTED_PROJECT_URL', stagingOrigin);
  if (disabledFlags.some(flag => env.get(flag) !== 'false') ||
      env.get('SOLAPATH_BILLING_EXPECTED_PROJECT_URL') !== stagingOrigin) {
    throw new Error('staging_off_configuration_failed');
  }
}
