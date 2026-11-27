/**
 * Server-aligned clock. Simulated positions, freshness ("updated 20 s ago") and expiry are computed
 * from timestamps the server wrote, so the browser corrects for its own clock being off.
 */
let offsetMs = 0;

export function setServerTime(serverTime: number) {
  const next = serverTime - Date.now();
  // Ignore small jitter caused by network latency.
  if (Math.abs(next - offsetMs) > 1500) offsetMs = next;
}

export const serverNow = () => Date.now() + offsetMs;
