import './client';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { SplashScreen } from '@capacitor/splash-screen';
import { LanguageProvider } from '@/lib/i18n';
import { cleanupDataExportCache } from '@/lib/dataExportFile';
import ExportCandidate from './App';
import '@/index.css';

const denied = () => { throw new Error('staging_export_network_disabled'); };
// The SDK and collector use the guarded fetch. Disable alternative web transports.
Object.defineProperty(globalThis, 'XMLHttpRequest', { value: class { constructor() { denied(); } } });
Object.defineProperty(globalThis, 'WebSocket', { value: class { constructor() { denied(); } } });
Object.defineProperty(globalThis, 'EventSource', { value: class { constructor() { denied(); } } });
window.open = denied;
Object.defineProperty(navigator, 'sendBeacon', { value: denied });

async function start() {
  await cleanupDataExportCache();
  if (Capacitor.isNativePlatform()) {
    await App.addListener('appStateChange', ({ isActive }) => {
      if (isActive) void cleanupDataExportCache().catch(() => undefined);
    });
    await SplashScreen.hide();
  }
  ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><LanguageProvider><ExportCandidate /></LanguageProvider></React.StrictMode>);
}
void start().catch(() => {
  document.getElementById('root')!.textContent = 'Export unavailable. Reopen this test app. / Exportación no disponible. Vuelve a abrir esta app de prueba.';
});
