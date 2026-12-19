import { exportAccountDataWithEmailHistory } from '@/lib/dataExportEmailHistory';

// Build-time opt-in only. The existing download remains available on servers
// that lack the six requester-only projections. Never fall back after an error.
export const regularAccountExport = import.meta.env.VITE_SOLAPATH_ACCOUNT_EXPORT === 'v9'
  ? { exportCollector: exportAccountDataWithEmailHistory, extendedExport: true }
  : {};
