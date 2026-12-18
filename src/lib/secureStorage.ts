import { SecureStorage, KeychainAccess } from '@aparajita/capacitor-secure-storage';

const AUTH_PREFIX = 'solapath_auth_';

let initError: string | null = null;

const secureStorageReady = (async () => {
  try {
    await SecureStorage.setKeyPrefix(AUTH_PREFIX);
    await SecureStorage.setDefaultKeychainAccess(
      KeychainAccess.whenUnlockedThisDeviceOnly,
    );
    await SecureStorage.setSynchronize(false);
  } catch (err) {
    initError = err instanceof Error ? err.message : 'initialization failed';
  }
})();

export const secureStorageAdapter = {
  async getItem(key: string): Promise<string | null> {
    await secureStorageReady;
    if (initError) return null;
    try {
      return await SecureStorage.getItem(key);
    } catch {
      return null;
    }
  },

  async setItem(key: string, value: string): Promise<void> {
    await secureStorageReady;
    if (initError) {
      throw new Error(`Auth session could not be persisted: ${initError}`);
    }
    try {
      await SecureStorage.setItem(key, value);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'secure storage write failed';
      throw new Error(`Auth session could not be persisted: ${msg}`);
    }
  },

  async removeItem(key: string): Promise<void> {
    await secureStorageReady;
    if (initError) throw new Error('Auth session could not be removed');
    // The plugin prefix also contains device-local purchase reminders.
    // Retry only this session key and verify that it is gone.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await SecureStorage.removeItem(key);
        if (await SecureStorage.getItem(key) === null) return;
      } catch {
        // Never include device or session details in the reported error.
      }
    }
    throw new Error('Auth session could not be removed');
  },
};

// The checkout record is independent of the auth session. Propagate storage
// failures and never fall back to clearing other keys on removal.
async function checkoutKey(digest: string) {
  await secureStorageReady;
  if (initError || !/^[a-f0-9]{64}$/.test(digest)) throw Error('review_unavailable');
  return 'production_checkout_v1_' + digest;
}
export const checkoutStorage = {
  async read(digest: string) {
    return SecureStorage.getItem(await checkoutKey(digest));
  },
  async write(digest: string, value: string) {
    await SecureStorage.setItem(await checkoutKey(digest), value);
  },
  async remove(digest: string) {
    await SecureStorage.removeItem(await checkoutKey(digest));
  },
};
