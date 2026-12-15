// This generated offline app has synthetic sessions and no Keychain plugin.
// Refuse credential operations; never replace production secure storage with
// localStorage or a silent success. Only prepare-web.mjs selects this boundary.
const unavailable = async () => { throw new Error('Credential storage is unavailable in the offline recovery test'); };
export const secureStorageAdapter = {
  getItem: unavailable,
  setItem: unavailable,
  removeItem: unavailable,
};
