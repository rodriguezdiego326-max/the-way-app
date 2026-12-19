import { useEffect, useRef, useState } from 'react';
import { saveMemoryPreference } from '@/lib/memoryPreference';
import type { Profile } from '@/lib/types';

export function useMemoryPreference(profile: Profile | null, refresh?: () => void) {
  const enabled = profile?.memory_enabled === true;
  const [value, setValue] = useState(enabled);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const saving = useRef(false);
  const owner = profile?.id;
  const current = useRef<string | undefined>(undefined);
  useEffect(() => {
    current.current = owner;
    return () => { current.current = undefined; };
  }, [owner]);
  useEffect(() => { setValue(enabled); }, [enabled, owner]);

  async function toggle() {
    if (!owner || saving.current) return;
    saving.current = true;
    setBusy(true);
    setFailed(false);
    try {
      const result = await saveMemoryPreference(owner, !value);
      if (current.current !== owner) return;
      setValue(result);
      refresh?.();
    } catch {
      if (current.current === owner) setFailed(true);
    } finally {
      saving.current = false;
      if (current.current === owner) setBusy(false);
    }
  }
  return { value, busy, failed, toggle };
}
