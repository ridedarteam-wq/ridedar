/**
 * Client state for ONE signed-in area (commuter, driver or administrator) per browser tab.
 *
 * - Data comes from the RideDar server as a role-scoped snapshot; the browser never holds other
 *   users' records and never decides permissions.
 * - A WebSocket (/api/<portal>/ws) tells the tab when anything changed; the tab then re-fetches its
 *   snapshot. If the connection drops, the last data stays visible and a banner says so.
 * - Each area has its own session cookie, so a commuter, a driver and an administrator can be
 *   signed in side by side in different tabs of the same browser.
 */
import { create } from 'zustand';
import type { Portal, PublicConfig, SafeUser, Snapshot } from '../types';
import { api, setApiHooks } from '../services/api';
import { setServerTime } from '../lib/clock';

export type LoadStatus = 'idle' | 'loading' | 'ready' | 'signed_out' | 'error';
export type Connection = 'connecting' | 'live' | 'reconnecting' | 'offline';

export function emptySnapshot(config: PublicConfig = { evaluationMode: false }): Snapshot {
  return {
    schemaVersion: 0,
    seededAt: 0,
    serverTime: Date.now(),
    config,
    settings: { waitingSignalTtlMin: 20, waitingRateLimitSec: 60, maxLocationAccuracyM: 150, maxDistanceFromRouteKm: 3, staleGpsAfterSec: 60, gpsUnavailableAfterSec: 300, shareLinkTtlMin: 120, approachingWithinKm: 2.5 },
    users: [],
    cooperatives: [],
    routes: [],
    vehicles: [],
    operators: [],
    drivers: [],
    vehicleAssignments: [],
    driverAuthorizations: [],
    documentTypes: [],
    driverDocuments: [],
    vehicleRecords: [],
    trips: [],
    waitingSignals: [],
    shares: [],
    shareAccessLog: [],
    violations: [],
    adminNotifications: [],
    userNotifications: [],
  };
}

interface StoreState {
  portal: Portal | null;
  db: Snapshot;
  user: SafeUser | null;
  status: LoadStatus;
  connection: Connection;
  loadError: string | null;
  /** Load (or switch to) a portal: validates the session cookie with the server and opens the live channel. */
  enterPortal: (portal: Portal) => void;
  /** After a successful login/registration. */
  signedIn: (portal: Portal, user: SafeUser, snapshot?: Snapshot) => void;
  signOut: (portal: Portal) => Promise<void>;
  refresh: () => void;
}

export const useStore = create<StoreState>((set, get) => ({
  portal: null,
  db: emptySnapshot(),
  user: null,
  status: 'idle',
  connection: 'connecting',
  loadError: null,

  enterPortal: (portal) => {
    const s = get();
    if (s.portal === portal && (s.status === 'ready' || s.status === 'loading')) return;
    set({ portal, status: 'loading', loadError: null, ...(s.portal !== portal ? { db: emptySnapshot(s.db.config), user: null } : {}) });
    void loadSession(portal);
  },

  signedIn: (portal, user, snapshot) => {
    set({ portal, user, status: 'ready', loadError: null, ...(snapshot ? { db: snapshot } : {}) });
    if (snapshot) setServerTime(snapshot.serverTime);
    connectSocket(portal);
  },

  signOut: async (portal) => {
    disconnectSocket();
    set({ status: 'signed_out', user: null, db: emptySnapshot(get().db.config) });
    await api.auth.logout(portal);
  },

  refresh: () => scheduleRefresh(0),
}));

async function loadSession(portal: Portal) {
  const res = await api.auth.status(portal);
  if (useStore.getState().portal !== portal) return;
  if (res.ok && res.value.user) {
    if (res.snapshot) {
      setServerTime(res.snapshot.serverTime);
      useStore.setState({ db: res.snapshot });
    }
    useStore.setState({ user: res.value.user, status: 'ready', loadError: null });
    connectSocket(portal);
  } else if (res.ok) {
    disconnectSocket();
    useStore.setState({ status: 'signed_out', user: null });
  } else {
    useStore.setState({ status: 'error', loadError: res.error });
  }
}

/* ------------------------------------------------------------------ */
/* Live updates                                                         */
/* ------------------------------------------------------------------ */

let socket: WebSocket | null = null;
let socketPortal: Portal | null = null;
let retryTimer: number | undefined;
let retryDelay = 1000;
let refreshTimer: number | undefined;

function scheduleRefresh(delay = 120) {
  window.clearTimeout(refreshTimer);
  refreshTimer = window.setTimeout(async () => {
    const { portal, status } = useStore.getState();
    if (!portal || status !== 'ready') return;
    await api.auth.state(portal); // snapshot is applied by the API hook
  }, delay);
}

function connectSocket(portal: Portal) {
  if (socket && socketPortal === portal && socket.readyState <= WebSocket.OPEN) return;
  disconnectSocket();
  socketPortal = portal;
  const url = `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/api/${portal}/ws`;
  let ws: WebSocket;
  try {
    ws = new WebSocket(url);
  } catch {
    scheduleReconnect(portal);
    return;
  }
  socket = ws;
  ws.onopen = () => {
    retryDelay = 1000;
    useStore.setState({ connection: 'live' });
    scheduleRefresh(0); // catch up on anything missed while disconnected
  };
  ws.onmessage = (e) => {
    try {
      const msg = JSON.parse(String(e.data)) as { type: string };
      if (msg.type === 'changed') scheduleRefresh();
    } catch {
      /* ignore malformed frames */
    }
  };
  ws.onclose = (e) => {
    if (socket !== ws) return;
    socket = null;
    if (e.code === 4001) {
      // The server ended this session (logout elsewhere, password reset or deactivation).
      void loadSession(portal);
      return;
    }
    scheduleReconnect(portal);
  };
}

function scheduleReconnect(portal: Portal) {
  const { portal: current, status } = useStore.getState();
  if (current !== portal || status !== 'ready') return;
  useStore.setState({ connection: navigator.onLine === false ? 'offline' : 'reconnecting' });
  window.clearTimeout(retryTimer);
  retryTimer = window.setTimeout(() => connectSocket(portal), retryDelay);
  retryDelay = Math.min(retryDelay * 2, 15_000);
}

function disconnectSocket() {
  window.clearTimeout(retryTimer);
  const ws = socket;
  socket = null;
  socketPortal = null;
  if (ws && ws.readyState <= WebSocket.OPEN) ws.close();
}

setApiHooks({
  snapshot: (portal, snapshot) => {
    const s = useStore.getState();
    if (s.portal !== portal) return;
    setServerTime(snapshot.serverTime);
    const me = s.user ? snapshot.users.find((u) => u.id === s.user!.id) : undefined;
    if (s.user && !me) {
      // Another account signed in to this area in another tab of this browser (sessions are per
      // browser). Switch this tab to that account instead of mixing two people's data.
      void loadSession(portal);
      return;
    }
    useStore.setState({ db: snapshot, ...(me ? { user: me } : {}) });
  },
  unauthenticated: (portal) => {
    if (useStore.getState().portal !== portal) return;
    disconnectSocket();
    useStore.setState({ status: 'signed_out', user: null });
  },
  network: (ok) => {
    const s = useStore.getState();
    if (!ok && s.connection === 'live') useStore.setState({ connection: navigator.onLine === false ? 'offline' : 'reconnecting' });
    else if (ok && s.connection !== 'live' && socket?.readyState === WebSocket.OPEN) useStore.setState({ connection: 'live' });
  },
});

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    const { portal, status } = useStore.getState();
    if (!portal || status !== 'ready') return;
    if (socket?.readyState === WebSocket.OPEN) {
      // The socket survived the outage: just catch up.
      useStore.setState({ connection: 'live' });
      scheduleRefresh(0);
    } else {
      disconnectSocket();
      retryDelay = 1000;
      connectSocket(portal);
    }
  });
  window.addEventListener('offline', () => {
    if (useStore.getState().status === 'ready') useStore.setState({ connection: 'offline' });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') scheduleRefresh(0);
  });
}

/* Convenience selectors */
export const useDb = () => useStore((s) => s.db);
export const useConfig = () => useStore((s) => s.db.config);

export function useCurrentUser() {
  return useStore((s) => s.user);
}

export function useCurrentDriver() {
  const db = useDb();
  const user = useCurrentUser();
  return user?.role === 'driver' ? (db.drivers.find((d) => d.userId === user.id) ?? null) : null;
}
