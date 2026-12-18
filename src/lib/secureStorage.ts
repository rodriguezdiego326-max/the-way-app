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

// Auth normally presents a failed read as an absent session. During deletion
// cleanup that fallback cannot prove that the old session is gone.
let authReadErrors = 0;
export async function checkedSessionRead<T>(read: () => Promise<T>): Promise<T> {
  const errors = authReadErrors;
  const value = await read();
  if (errors !== authReadErrors) throw Error('session_read_failed');
  return value;
}

export const secureStorageAdapter = {
  async getItem(key: string): Promise<string | null> {
    await secureStorageReady;
    if (initError) { authReadErrors++; return null; }
    try {
      return await SecureStorage.getItem(key);
    } catch {
      authReadErrors++;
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

// One confirmed closure at a time. Use the same non-synchronizing,
// device-only Keychain policy as auth, but never an auth or purchase key.
const closedAccountKey = 'closed_account_v1';
const validOwner = (owner: string) => /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(owner);
async function readClosedAccount() {
  await secureStorageReady;
  if (initError) throw Error('cleanup_unavailable');
  const owner = await SecureStorage.getItem(closedAccountKey);
  if (owner !== null && (typeof owner !== 'string' || !validOwner(owner))) throw Error('cleanup_unavailable');
  return owner;
}
export const closedAccountStorage = {
  read: readClosedAccount,
  async record(owner: string) {
    if (!validOwner(owner) || await readClosedAccount() !== null) throw Error('cleanup_unavailable');
    await SecureStorage.setItem(closedAccountKey, owner);
    if (await readClosedAccount() !== owner) throw Error('cleanup_unavailable');
  },
  async complete(owner: string) {
    const stored = await readClosedAccount();
    if (stored === null) return;
    if (stored !== owner) throw Error('cleanup_unavailable');
    await SecureStorage.removeItem(closedAccountKey);
    if (await readClosedAccount() !== null) throw Error('cleanup_unavailable');
  },
};
