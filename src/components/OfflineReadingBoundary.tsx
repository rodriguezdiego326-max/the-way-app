import { useState, type ReactNode } from 'react';
import ErrorBoundary from '@/components/ErrorBoundary';
import OfflineBibleScreen from '@/screens/OfflineBibleScreen';

interface OfflineReadingBoundaryProps {
  renderApp: (onReadOfflineBible: () => void) => ReactNode;
}

export default function OfflineReadingBoundary({ renderApp }: OfflineReadingBoundaryProps) {
  // This is a public Scripture route, never evidence of an authenticated profile.
  // Do not mount account, activity, onboarding, or push hooks on an offline start.
  const [readingOffline, setReadingOffline] = useState(
    () => typeof navigator !== 'undefined' && navigator.onLine === false,
  );

  if (readingOffline) {
    return <ErrorBoundary><OfflineBibleScreen onReturnToApp={() => setReadingOffline(false)} /></ErrorBoundary>;
  }

  // Returning creates a fresh account shell and repeats its existing checks.
  // Do not automatically replace an active form/reader on network events.
  // Manual entry also works when the platform's connectivity hint is inaccurate.
  return renderApp(() => setReadingOffline(true));
}
