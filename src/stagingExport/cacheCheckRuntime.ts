import { App } from '@capacitor/app';
import config from 'virtual:staging-export-config';
import { CacheCheck } from './cacheCheck';
import { nativeCachePort } from './cacheCheckNative';

export const cacheCheck = new CacheCheck(nativeCachePort, config.sourceCommit);
export const cacheCheckLocked = () => cacheCheck.snapshot().busy || !['ready', 'unsupported'].includes(cacheCheck.snapshot().phase);
let listening: Promise<void> | undefined;
export async function initializeCacheCheck() {
  if (nativeCachePort.nativeIos() && !listening) {
    listening = App.addListener('appStateChange', ({ isActive }) => { void cacheCheck.appState(isActive); })
      .then(() => undefined).catch(error => { listening = undefined; throw error; });
  }
  await listening;
  await cacheCheck.initialize();
}
