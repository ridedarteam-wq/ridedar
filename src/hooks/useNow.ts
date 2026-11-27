import { useEffect, useState } from 'react';
import { serverNow } from '../lib/clock';

/** Re-renders the caller every `intervalMs` and returns the current (server-aligned) time. */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => serverNow());
  useEffect(() => {
    const id = window.setInterval(() => setNow(serverNow()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}
