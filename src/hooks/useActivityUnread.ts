import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchUnreadCounts, subscribeToActivity, type UnreadCounts } from '@/lib/activityEngine';

type LoginScope = { userId: string | null; generation: number };

export function useActivityUnread(userId: string | null, generation = 0) {
  const scopeRef = useRef<LoginScope>({ userId, generation });
  if (scopeRef.current.userId !== userId || scopeRef.current.generation !== generation) {
    scopeRef.current = { userId, generation };
  }
  const scope = scopeRef.current;
  const [result, setResult] = useState<{ scope: LoginScope; counts: UnreadCounts } | null>(null);

  const refresh = useCallback(async () => {
    if (!scope.userId || scopeRef.current !== scope) return;
    try {
      const next = await fetchUnreadCounts();
      if (scopeRef.current === scope) setResult({ scope, counts: next });
    } catch {
      // Badges are advisory; keep the last known counts only for this login.
    }
  }, [scope]);

  useEffect(() => {
    // Retire previous counts without waiting for the new network response.
    setResult(previous => previous?.scope === scope ? previous : null);
    if (!scope.userId) return;
    void refresh();
    const unsubscribe = subscribeToActivity(scope.userId, () => { void refresh(); });
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      unsubscribe();
    };
  }, [scope, refresh]);

  return { counts: result?.scope === scope ? result.counts : null, refresh };
}
