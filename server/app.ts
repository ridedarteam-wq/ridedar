/**
 * RideDar API server (Express + SQLite + WebSocket).
 *
 *   /api/public/*    no account (route overview, Trusted Contact links)
 *   /api/commuter/*  commuter session cookie (rd_commuter, Path=/api/commuter)
 *   /api/driver/*    driver session cookie   (rd_driver,   Path=/api/driver)
 *   /api/admin/*     admin session cookie    (rd_admin,    Path=/api/admin)
 *
 * Every privileged route checks the session on the server and the account's role in the database;
 * nothing in the browser (URL, localStorage, cookies it can't read) can grant driver or admin access.
 * Each route runs the same business rules (src/services/rules.ts) and persists through the store.
 * After any change, connected browsers receive a WebSocket "changed" message and re-fetch their
 * own role-scoped data.
 */
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import express, { type NextFunction, type Request, type Response } from 'express';
import { WebSocketServer, type WebSocket } from 'ws';
import type { GPSLocation, GpsSource, LngLat, Portal, PublicConfig, Result, RouteDirection, ShareFields, SystemSettings, User, Vehicle, Violation } from '../src/types';
import {
  activateTrip,
  addDriverDocument,
  addVehicleRecord,
  assignPrimaryDriver,
  createDriverAuthorization,
  deleteVehicleRecord,
  registerVehicle,
  revokeDriverAuthorization,
  updateVehicleRecord,
  upsertOperator,
  authenticate,
  cancelActivation,
  completeWaitingSignal,
  changePassword,
  createDriverAccount,
  createShare,
  createWaitingSignal,
  deleteDriverDocument,
  DOCUMENT_MIME_TYPES,
  endTrip,
  MAX_DOCUMENT_BYTES,
  isValidLngLat,
  logShareAccess,
  markAdminNotificationsRead,
  markUserNotificationsRead,
  parseDepartureList,
  recordTripLocation,
  registerCommuter,
  resolveShare,
  reviewDriverDocument,
  runHousekeeping,
  setDriverAccountStatus,
  setDutyStatus,
  setTripGpsMode,
  startTrip,
  stopShare,
  updateCommuterProfile,
  updateCooperative,
  updateDriver,
  updateSettings,
  updateShareLocation,
  upsertDocumentType,
  upsertVariant,
  upsertVehicle,
  upsertViolation,
} from '../src/services/rules';
import { refreshSampleTrips } from '../src/data/seed';
import { isOpenTrip } from '../src/lib/trips';
import type { ServerConfig } from './config';
import { RideDarStore } from './store';
import { snapshotFor, safeUser, sharedTripView } from './scope';
import { clearedCookie, COOKIE_NAME, parseCookies, RateLimiter, scryptHasher, sessionCookie } from './security';

/* ------------------------------------------------------------------ */
/* Input validation                                                     */
/* ------------------------------------------------------------------ */

class BadInput extends Error {}

function text(v: unknown, field: string, opts: { max?: number; optional?: boolean } = {}): string {
  if (v == null || v === '') {
    if (opts.optional) return '';
    throw new BadInput(`${field} is required.`);
  }
  if (typeof v !== 'string') throw new BadInput(`${field} must be text.`);
  if (v.length > (opts.max ?? 200)) throw new BadInput(`${field} is too long.`);
  return v;
}

function oneOf<T extends string>(v: unknown, field: string, values: readonly T[]): T {
  if (typeof v !== 'string' || !values.includes(v as T)) throw new BadInput(`Choose a valid ${field}.`);
  return v as T;
}

function number(v: unknown, field: string, min: number, max: number): number {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new BadInput(`${field} must be between ${min} and ${max}.`);
  return n;
}

function idList(v: unknown): string[] {
  if (!Array.isArray(v) || v.length > 500 || v.some((x) => typeof x !== 'string' || x.length > 60)) throw new BadInput('Invalid list of IDs.');
  return v as string[];
}

/** A location fix from a browser. The server stamps the time itself. */
function fix(v: unknown, source: GpsSource = 'device'): GPSLocation {
  const o = (v ?? {}) as { coordinates?: unknown; accuracy?: unknown };
  if (!isValidLngLat(o.coordinates)) throw new BadInput('Location coordinates are invalid.');
  return { coordinates: [Number(o.coordinates[0].toFixed(6)), Number(o.coordinates[1].toFixed(6))] as LngLat, accuracy: number(o.accuracy, 'Accuracy', 0.1, 100_000), timestamp: Date.now(), source };
}

const STATUS: Record<string, number> = {
  validation: 422,
  ineligible: 422,
  auth: 401,
  unauthenticated: 401,
  password_change_required: 403,
  forbidden: 403,
  deactivated: 403,
  simulated_disabled: 403,
  not_found: 404,
  conflict: 409,
  state: 409,
  inactive: 409,
  duplicate: 409,
  active_elsewhere: 409,
  substituted: 409,
  unassigned: 409,
  vehicle_inactive: 409,
  mismatch: 409,
  rate_limited: 429,
  limit: 429,
  storage: 503,
};

/* ------------------------------------------------------------------ */
/* Server factory                                                       */
/* ------------------------------------------------------------------ */

export interface RideDarServer {
  app: express.Express;
  store: RideDarStore;
  attachWebSockets(server: Server): void;
  close(): void;
}

interface Locals {
  user: User;
  token: string;
  tokenHash: string;
  portal: Portal;
}

export function createRideDarServer(config: ServerConfig): RideDarServer {
  const store = new RideDarStore(config, scryptHasher);
  const publicConfig: PublicConfig = { evaluationMode: config.evaluationMode };
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', 1);

  const limits = {
    api: new RateLimiter(600, 60_000),
    loginAccount: new RateLimiter(5, 15 * 60_000),
    loginIp: new RateLimiter(30, 15 * 60_000),
    register: new RateLimiter(10, 60 * 60_000),
    waiting: new RateLimiter(10, 10 * 60_000),
    share: new RateLimiter(120, 60_000),
  };

  const ipOf = (req: Request) => req.ip ?? req.socket.remoteAddress ?? null;
  const loc = (res: Response) => res.locals as Locals;

  const audit = (req: Request, res: Response | null, action: string, target: string | null, details = '') => {
    const user = res ? (res.locals as Partial<Locals>).user : undefined;
    store.audit({ actorUserId: user?.id ?? null, actorLogin: user?.login ?? 'anonymous', action, target, details, ip: ipOf(req) });
  };

  /** Sends a rule result; on success includes the caller's fresh role-scoped snapshot. */
  const reply = <T>(res: Response, result: Result<T>, value: (v: T) => unknown = () => null) => {
    if (!result.ok) return res.status(STATUS[result.code ?? ''] ?? 400).json({ ok: false, error: result.error, code: result.code });
    const { user } = res.locals as Partial<Locals>;
    const fresh = user ? store.db.users.find((u) => u.id === user.id) : undefined;
    res.json({ ok: true, value: value(result.value), snapshot: fresh ? snapshotFor(store.db, fresh, publicConfig, Date.now()) : undefined });
  };

  /* -------------------------------- middleware -------------------------------- */

  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    const wait = limits.api.consume(`ip:${ipOf(req)}`);
    if (wait) return res.status(429).setHeader('Retry-After', String(wait)).json({ ok: false, error: 'Too many requests. Please slow down.', code: 'rate_limited' });
    // CSRF defence in depth (cookies are already SameSite=Strict): state-changing requests must come
    // from RideDar's own pages, which send this header; plain cross-site forms cannot.
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
      if (req.get('x-ridedar-client') !== 'web') return res.status(403).json({ ok: false, error: 'Request rejected.', code: 'forbidden' });
      const origin = req.get('origin');
      if (origin) {
        try {
          if (new URL(origin).host !== req.get('host')) return res.status(403).json({ ok: false, error: 'Cross-site request rejected.', code: 'forbidden' });
        } catch {
          return res.status(403).json({ ok: false, error: 'Request rejected.', code: 'forbidden' });
        }
      }
    }
    next();
  });
  // Small JSON bodies everywhere, except driver-document uploads (base64, max 5 MB file).
  const smallJson = express.json({ limit: '64kb' });
  const uploadJson = express.json({ limit: '7mb' });
  const isUpload = (p: string) => /^\/admin\/drivers\/[^/]+\/documents$/.test(p) || /^\/admin\/vehicles\/[^/]+\/records$/.test(p);
  app.use('/api', (req, res, next) => (isUpload(req.path) && req.method === 'POST' ? uploadJson : smallJson)(req, res, next));

  /** Resolves the portal session cookie and re-checks the account in the database. */
  const resolveSession = (portal: Portal, req: Request, res: Response): Locals | null => {
    const token = parseCookies(req)[COOKIE_NAME[portal]] ?? '';
    const session = token ? store.getSession(token, portal) : null;
    const user = session ? store.db.users.find((u) => u.id === session.userId) : undefined;
    if (!session || !user || user.role !== portal || user.accountStatus !== 'active') {
      if (session) store.deleteSession(token);
      if (token) res.setHeader('Set-Cookie', clearedCookie(portal, config.secureCookies));
      return null;
    }
    return { user, token, tokenHash: session.tokenHash, portal };
  };

  /** Every privileged route passes through this check on EVERY request. */
  const requireSession = (portal: Portal) => (req: Request, res: Response, next: NextFunction) => {
    const found = resolveSession(portal, req, res);
    if (!found) return res.status(401).json({ ok: false, error: 'Your session has ended. Please log in again.', code: 'unauthenticated' });
    Object.assign(res.locals, found);
    next();
  };

  /* -------------------------------- public -------------------------------- */

  const pub = express.Router();
  pub.get('/config', (_req, res) => res.json({ ok: true, value: publicConfig }));

  pub.get('/overview', (_req, res) => {
    const db = store.db;
    res.json({
      ok: true,
      value: db.routes.map((r) => ({
        id: r.id,
        name: r.name,
        municipality: r.municipality,
        color: r.color,
        cooperativeName: db.cooperatives.find((c) => c.id === r.cooperativeId)?.name ?? '',
        outboundActive: db.trips.filter((t) => t.routeId === r.id && t.direction === 'outbound' && isOpenTrip(t)).length,
        inboundActive: db.trips.filter((t) => t.routeId === r.id && t.direction === 'inbound' && isOpenTrip(t)).length,
      })),
    });
  });

  pub.get('/share/:token', (req, res) => {
    const token = String(req.params.token);
    if (limits.share.consume(`share:${ipOf(req)}`)) return res.status(429).json({ ok: false, error: 'Too many requests. Please wait a moment.', code: 'rate_limited' });
    if (!/^[0-9a-f]{32}$/.test(token)) return res.status(404).json({ ok: false, error: 'This link is invalid.', code: 'invalid' });
    const now = Date.now();
    const found = resolveShare(store.db, token, now);
    if (!found.ok) return res.status(found.code === 'invalid' ? 404 : 410).json({ ok: false, error: found.error, code: found.code });
    store.mutate((d, t) => {
      const before = d.shareAccessLog.length;
      logShareAccess(d, found.value.id, t);
      return d.shareAccessLog.length > before ? { ok: true, value: null } : { ok: false, error: 'noop' };
    });
    const view = sharedTripView(store.db, found.value.id, publicConfig, now);
    if (!view) return res.status(404).json({ ok: false, error: 'Trip not found.', code: 'not_found' });
    res.json({ ok: true, value: view });
  });
  app.use('/api/public', pub);

  if (config.allowTestReset) {
    app.post('/api/dev/reset', (_req, res) => {
      store.reset();
      closeAllSockets();
      res.json({ ok: true });
    });
  }

  /* -------------------------------- shared auth routes -------------------------------- */

  function authRoutes(portal: Portal) {
    const r = express.Router();

    r.post('/auth/login', (req, res) => {
      const login = text(req.body?.login, portal === 'commuter' ? 'Email' : portal === 'driver' ? 'Driver ID' : 'Username', { max: 120 });
      const password = text(req.body?.password, 'Password', { max: 200 });
      const ip = ipOf(req);
      const accountKey = `${portal}|${login.trim().toLowerCase()}`;
      const wait = Math.max(limits.loginAccount.retryAfter(accountKey), limits.loginIp.retryAfter(`ip:${ip}`));
      if (wait) {
        const minutes = Math.ceil(wait / 60);
        return res.status(429).json({ ok: false, error: `Too many failed attempts. Try again in ${minutes} minute${minutes > 1 ? 's' : ''}.`, code: 'rate_limited' });
      }
      const result = store.mutate((d, now) => authenticate(d, portal, login, password, scryptHasher, now));
      if (!result.ok) {
        limits.loginAccount.hit(accountKey);
        limits.loginIp.hit(`ip:${ip}`);
        if (portal !== 'commuter') store.audit({ actorUserId: null, actorLogin: login.slice(0, 60), action: `${portal}.login_failed`, target: null, details: result.code ?? '', ip });
        return res.status(result.code === 'deactivated' ? 403 : 401).json({ ok: false, error: result.error, code: result.code });
      }
      limits.loginAccount.reset(accountKey);
      const old = parseCookies(req)[COOKIE_NAME[portal]];
      if (old) store.deleteSession(old);
      const token = store.createSession(result.value.id, portal, ip, req.get('user-agent') ?? null);
      res.setHeader('Set-Cookie', sessionCookie(portal, token, config.secureCookies));
      if (portal !== 'commuter') store.audit({ actorUserId: result.value.id, actorLogin: result.value.login, action: `${portal}.login`, target: null, details: '', ip });
      const user = store.db.users.find((u) => u.id === result.value.id)!;
      res.json({ ok: true, value: { user: safeUser(user) }, snapshot: snapshotFor(store.db, user, publicConfig, Date.now()) });
    });

    r.post('/auth/logout', (req, res) => {
      const token = parseCookies(req)[COOKIE_NAME[portal]];
      if (token) {
        store.deleteSession(token);
        closeSockets((c) => c.token === token);
      }
      res.setHeader('Set-Cookie', clearedCookie(portal, config.secureCookies));
      res.json({ ok: true });
    });

    /** "Am I signed in?" Always 200, so signed-out visitors don't produce errors. */
    r.get('/auth/status', (req, res) => {
      const found = resolveSession(portal, req, res);
      if (!found) return res.json({ ok: true, value: { user: null } });
      res.json({ ok: true, value: { user: safeUser(found.user) }, snapshot: snapshotFor(store.db, found.user, publicConfig, Date.now()) });
    });

    r.use(requireSession(portal));

    r.get('/session', (_req, res) => {
      const { user } = loc(res);
      res.json({ ok: true, value: { user: safeUser(user) }, snapshot: snapshotFor(store.db, user, publicConfig, Date.now()) });
    });
    r.get('/state', (_req, res) => res.json({ ok: true, value: null, snapshot: snapshotFor(store.db, loc(res).user, publicConfig, Date.now()) }));

    r.post('/auth/password', (req, res) => {
      const { user, tokenHash } = loc(res);
      const current = text(req.body?.currentPassword, 'Current password', { max: 200 });
      const next = text(req.body?.newPassword, 'New password', { max: 200 });
      const result = store.mutate((d) => changePassword(d, user.id, current, next, scryptHasher));
      if (result.ok) {
        store.deleteSessionsForUser(user.id, tokenHash); // sign out other devices
        closeSockets((c) => c.userId === user.id && c.tokenHash !== tokenHash);
        if (portal !== 'commuter') audit(req, res, `${portal}.password_changed`, user.login);
      }
      reply(res, result);
    });
    return r;
  }

  /* -------------------------------- commuter -------------------------------- */

  const commuter = express.Router();
  commuter.post('/auth/register', (req, res) => {
    const ip = ipOf(req);
    if (limits.register.retryAfter(`reg:${ip}`)) return res.status(429).json({ ok: false, error: 'Too many new accounts from this network. Try again later.', code: 'rate_limited' });
    const input = {
      fullName: text(req.body?.fullName, 'Full name', { max: 100 }),
      email: text(req.body?.email, 'Email', { max: 120 }),
      phone: text(req.body?.phone, 'Mobile number', { max: 20, optional: true }),
      password: text(req.body?.password, 'Password', { max: 128 }),
    };
    const result = store.mutate((d, now) => registerCommuter(d, input, now, scryptHasher));
    if (!result.ok) return res.status(422).json({ ok: false, error: result.error, code: result.code });
    limits.register.hit(`reg:${ip}`);
    const token = store.createSession(result.value.id, 'commuter', ip, req.get('user-agent') ?? null);
    res.setHeader('Set-Cookie', sessionCookie('commuter', token, config.secureCookies));
    const user = store.db.users.find((u) => u.id === result.value.id)!;
    res.json({ ok: true, value: { user: safeUser(user) }, snapshot: snapshotFor(store.db, user, publicConfig, Date.now()) });
  });
  commuter.use(authRoutes('commuter'));

  commuter.patch('/profile', (req, res) => {
    const patch = { fullName: text(req.body?.fullName, 'Full name', { max: 100 }), phone: text(req.body?.phone, 'Mobile number', { max: 20, optional: true }) };
    reply(res, store.mutate((d) => updateCommuterProfile(d, loc(res).user.id, patch)));
  });

  commuter.post('/waiting', (req, res) => {
    const { user } = loc(res);
    const source = oneOf(req.body?.source ?? 'device', 'location source', ['device', 'simulated'] as const);
    const location = fix(req.body, source);
    const tripId = text(req.body?.tripId, 'Trip', { max: 40 });
    if (limits.waiting.retryAfter(`wait:${user.id}`)) return res.status(429).json({ ok: false, error: 'You have sent many waiting signals recently. Please wait a few minutes.', code: 'rate_limited' });
    // Replacing the commuter's existing active signal is an explicit, confirmed choice.
    const replaceSignalId = text(req.body?.replaceSignalId, 'Signal to replace', { max: 40, optional: true }) || null;
    const result = store.mutate((d, now) =>
      createWaitingSignal(d, { commuterId: user.id, tripId, coordinates: location.coordinates, accuracy: location.accuracy, locationSource: source }, now, {
        allowSimulatedLocation: config.evaluationMode,
        replaceSignalId,
      }),
    );
    if (result.ok) limits.waiting.hit(`wait:${user.id}`);
    reply(res, result, (s) => ({ id: s.id, tripId: s.tripId }));
  });

  /** "Done Waiting": ends ONLY the commuter's own waiting signal (status completed). The trip is untouched. */
  const doneWaiting = (req: Request, res: Response) =>
    reply(res, store.mutate((d, now) => completeWaitingSignal(d, loc(res).user.id, String(req.params.id), now)), (s) => ({ id: s.id, status: s.status }));
  commuter.post('/waiting/:id/done', doneWaiting);
  // Older address kept for compatibility; it performs the same "Done Waiting" action.
  commuter.post('/waiting/:id/cancel', doneWaiting);

  commuter.post('/shares', (req, res) => {
    const { user } = loc(res);
    const f = (req.body?.fields ?? {}) as Partial<ShareFields>;
    const fields: ShareFields = { tripDetails: f.tripDetails === true, vehicleLocation: f.vehicleLocation === true, myLocation: f.myLocation === true, eta: f.eta === true };
    const source = oneOf(req.body?.locationSource ?? 'device', 'location source', ['device', 'simulated'] as const);
    if (source === 'simulated' && !config.evaluationMode) return res.status(403).json({ ok: false, error: 'Simulated locations are not accepted.', code: 'simulated_disabled' });
    const commuterLocation = req.body?.commuterLocation ? fix(req.body.commuterLocation, source) : null;
    const input = {
      commuterId: user.id,
      tripId: text(req.body?.tripId, 'Trip', { max: 40 }),
      contactLabel: text(req.body?.contactLabel, 'Contact label', { max: 40, optional: true }),
      fields,
      commuterLocation,
      durationMin: number(req.body?.durationMin, 'Duration', 5, 1440),
    };
    reply(res, store.mutate((d, now) => createShare(d, input, now)), (s) => ({ id: s.id, token: s.token }));
  });

  commuter.post('/shares/:id/stop', (req, res) => {
    reply(res, store.mutate((d) => stopShare(d, loc(res).user.id, String(req.params.id))), (s) => ({ id: s.id }));
  });

  commuter.post('/shares/:id/location', (req, res) => {
    const source = oneOf(req.body?.source ?? 'device', 'location source', ['device', 'simulated'] as const);
    if (source === 'simulated' && !config.evaluationMode) return res.status(403).json({ ok: false, error: 'Simulated locations are not accepted.', code: 'simulated_disabled' });
    const location = fix(req.body, source);
    reply(res, store.mutate((d) => updateShareLocation(d, loc(res).user.id, String(req.params.id), location)));
  });

  commuter.post('/notifications/read', (req, res) => {
    const ids = idList(req.body?.ids);
    reply(res, store.mutate((d) => markUserNotificationsRead(d, loc(res).user.id, ids)));
  });
  app.use('/api/commuter', commuter);

  /* -------------------------------- driver -------------------------------- */

  const driverRouter = express.Router();
  driverRouter.use(authRoutes('driver'));
  // Temporary passwords issued by the administrator must be replaced before anything else.
  driverRouter.use((req, res, next) => {
    if (loc(res).user.mustChangePassword && !['/session', '/state', '/auth/password', '/auth/logout', '/auth/status'].includes(req.path)) {
      return res.status(403).json({ ok: false, error: 'Change your temporary password to continue.', code: 'password_change_required' });
    }
    next();
  });
  const driverOf = (res: Response) => {
    const d = store.db.drivers.find((x) => x.userId === loc(res).user.id);
    if (!d) throw new BadInput('Driver record not found. Contact the LCC Terminal Administrator.');
    return d;
  };
  const gpsModeOf = (v: unknown): GpsSource => {
    const mode = oneOf(v ?? 'device', 'location source', ['device', 'simulated'] as const);
    if (mode === 'simulated' && !config.evaluationMode) throw new BadInput('Simulated GPS is only available in evaluation mode. Use this device’s GPS.');
    return mode;
  };

  driverRouter.post('/duty', (req, res) => {
    const status = oneOf(req.body?.status, 'duty status', ['on_duty', 'off_duty'] as const);
    reply(res, store.mutate((d) => setDutyStatus(d, driverOf(res).id, status)));
  });

  driverRouter.post('/trips', (req, res) => {
    const driver = driverOf(res);
    const direction = oneOf(req.body?.direction, 'direction', ['outbound', 'inbound'] as const) as RouteDirection;
    const start = req.body?.start === true;
    const gpsMode = gpsModeOf(req.body?.gpsMode);
    const first = req.body?.firstFix ? fix(req.body.firstFix) : null;
    const result = store.mutate((d, now) => {
      const a = activateTrip(d, driver.id, direction, now);
      if (!a.ok || !start) return a;
      const s = startTrip(d, driver.id, a.value.id, gpsMode, now);
      if (s.ok && first && gpsMode === 'device') recordTripLocation(d, driver.id, s.value.id, first);
      return s;
    });
    reply(res, result, (t) => ({ id: t.id, lifecycle: t.lifecycle, startedAt: t.startedAt }));
  });

  driverRouter.post('/trips/:id/start', (req, res) => {
    const driver = driverOf(res);
    const gpsMode = gpsModeOf(req.body?.gpsMode);
    const first = req.body?.firstFix ? fix(req.body.firstFix) : null;
    const id = String(req.params.id);
    const result = store.mutate((d, now) => {
      const s = startTrip(d, driver.id, id, gpsMode, now);
      if (s.ok && first && gpsMode === 'device') recordTripLocation(d, driver.id, id, first);
      return s;
    });
    reply(res, result, (t) => ({ id: t.id, lifecycle: t.lifecycle, startedAt: t.startedAt }));
  });

  driverRouter.post('/trips/:id/cancel', (req, res) => {
    const driver = driverOf(res);
    reply(res, store.mutate((d, now) => cancelActivation(d, driver.id, String(req.params.id), now)), (t) => ({ id: t.id }));
  });

  driverRouter.post('/trips/:id/end', (req, res) => {
    const driver = driverOf(res);
    reply(res, store.mutate((d, now) => endTrip(d, driver.id, String(req.params.id), now)), (v) => ({ id: v.trip.id, endedAt: v.trip.endedAt, closedSignals: v.closedSignals }));
  });

  driverRouter.post('/trips/:id/location', (req, res) => {
    const driver = driverOf(res);
    const location = fix(req.body);
    reply(res, store.mutate((d) => recordTripLocation(d, driver.id, String(req.params.id), location)));
  });

  driverRouter.post('/trips/:id/gps-mode', (req, res) => {
    const driver = driverOf(res);
    const mode = req.body?.mode === null ? null : gpsModeOf(req.body?.mode);
    reply(res, store.mutate((d, now) => setTripGpsMode(d, driver.id, String(req.params.id), mode, now)));
  });

  driverRouter.post('/notifications/read', (req, res) => {
    const ids = idList(req.body?.ids);
    reply(res, store.mutate((d) => markUserNotificationsRead(d, loc(res).user.id, ids)));
  });
  app.use('/api/driver', driverRouter);

  /* -------------------------------- administrator -------------------------------- */

  const admin = express.Router();
  admin.use(authRoutes('admin'));

  /** Private driver details (administrators only). */
  const driverDetails = (body: Record<string, unknown> | undefined) => ({
    fullName: text(body?.fullName, 'Full name', { max: 100 }),
    licenseNumber: text(body?.licenseNumber, 'License number', { max: 40, optional: true }),
    contactNumber: text(body?.contactNumber, 'Contact number', { max: 30, optional: true }),
    email: text(body?.email, 'E-mail', { max: 120, optional: true }),
    licenseExpiry: text(body?.licenseExpiry, 'License expiration', { max: 10, optional: true }),
    restrictionCodes: text(body?.restrictionCodes, 'Restriction codes', { max: 40, optional: true }),
  });

  admin.post('/drivers', (req, res) => {
    const input = {
      id: text(req.body?.id, 'Driver ID', { max: 20 }),
      ...driverDetails(req.body),
      cooperativeId: text(req.body?.cooperativeId, 'Cooperative', { max: 60 }),
      vehicleId: text(req.body?.vehicleId, 'Jeepney', { max: 20, optional: true }) || null,
      temporaryPassword: text(req.body?.temporaryPassword, 'Temporary password', { max: 128 }),
    };
    const result = store.mutate((d, now) => createDriverAccount(d, input, now, scryptHasher));
    if (result.ok) audit(req, res, 'driver.create', result.value.id, `vehicle=${result.value.vehicleId ?? 'none'}`);
    reply(res, result, (d) => ({ id: d.id }));
  });

  admin.patch('/drivers/:id', (req, res) => {
    const id = String(req.params.id);
    const newPassword = text(req.body?.newPassword, 'New password', { max: 128, optional: true }) || undefined;
    const patch = {
      ...driverDetails(req.body),
      // Omit `vehicleId` to leave the assignment unchanged; send null to unassign.
      vehicleId: req.body && 'vehicleId' in req.body ? text(req.body.vehicleId, 'Jeepney', { max: 20, optional: true }) || null : undefined,
      newPassword,
    };
    const before = store.db.drivers.find((d) => d.id === id);
    const result = store.mutate((d, now) => updateDriver(d, id, patch, scryptHasher, now));
    if (result.ok) {
      const changes = [
        before?.vehicleId !== result.value.vehicleId ? `jeepney ${before?.vehicleId ?? 'none'} -> ${result.value.vehicleId ?? 'none'}` : '',
        newPassword ? 'temporary password reset' : '',
      ].filter(Boolean);
      audit(req, res, 'driver.update', id, changes.join('; ') || 'details updated');
      if (newPassword) {
        store.deleteSessionsForUser(result.value.userId);
        closeSockets((c) => c.userId === result.value.userId);
      }
    }
    reply(res, result, (d) => ({ id: d.id }));
  });

  /* ---- Driver documents: stored privately, served only to administrators ---- */

  const MAGIC: Record<string, (b: Buffer) => boolean> = {
    'application/pdf': (b) => b.subarray(0, 5).toString('latin1') === '%PDF-',
    'image/png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  };

  admin.post('/drivers/:id/documents', (req, res) => {
    const driverId = String(req.params.id);
    const mimeType = oneOf(req.body?.mimeType, 'file type (PDF, PNG or JPEG)', DOCUMENT_MIME_TYPES);
    const base64 = text(req.body?.dataBase64, 'File', { max: 7_200_000 });
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) throw new BadInput('The file could not be read.');
    const data = Buffer.from(base64, 'base64');
    if (data.length === 0 || data.length > MAX_DOCUMENT_BYTES) throw new BadInput('The file must be smaller than 5 MB.');
    // Check the real content, not just the name or the browser's claim.
    if (!MAGIC[mimeType](data)) throw new BadInput('The file content does not match its type. Upload a PDF, PNG or JPEG file.');
    const storageKey = store.saveUpload(data);
    const { user } = loc(res);
    const result = store.mutate((d, now) =>
      addDriverDocument(
        d,
        {
          driverId,
          typeId: text(req.body?.typeId, 'Document type', { max: 40 }),
          fileName: text(req.body?.fileName, 'File name', { max: 200 }),
          mimeType,
          sizeBytes: data.length,
          storageKey,
          expiresOn: text(req.body?.expiresOn, 'Expiration date', { max: 10, optional: true }) || null,
          uploadedBy: user.login,
        },
        now,
      ),
    );
    if (!result.ok) store.deleteUpload(storageKey);
    else audit(req, res, 'document.upload', driverId, `${result.value.fileName} (${result.value.typeId})`);
    reply(res, result, (doc) => ({ id: doc.id }));
  });

  admin.get('/documents/:docId/file', (req, res) => {
    const doc = store.db.driverDocuments.find((d) => d.id === String(req.params.docId));
    const file = doc ? store.uploadPath(doc.storageKey) : null;
    if (!doc || !file) return res.status(404).json({ ok: false, error: 'Document not found.', code: 'not_found' });
    audit(req, res, 'document.view', doc.driverId, doc.fileName);
    res.setHeader('Content-Type', doc.mimeType);
    res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="${doc.fileName.replace(/"/g, '')}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.sendFile(file);
  });

  admin.patch('/documents/:docId', (req, res) => {
    const id = String(req.params.docId);
    const patch = {
      status: oneOf(req.body?.status, 'verification status', ['pending', 'verified', 'rejected'] as const),
      expiresOn: text(req.body?.expiresOn, 'Expiration date', { max: 10, optional: true }) || null,
      note: text(req.body?.note, 'Note', { max: 300, optional: true }),
    };
    const result = store.mutate((d, now) => reviewDriverDocument(d, id, patch, now));
    if (result.ok) audit(req, res, `document.${patch.status === 'verified' ? 'verify' : patch.status === 'rejected' ? 'reject' : 'update'}`, result.value.driverId, result.value.fileName);
    reply(res, result);
  });

  admin.delete('/documents/:docId', (req, res) => {
    const result = store.mutate((d) => deleteDriverDocument(d, String(req.params.docId)));
    if (result.ok) {
      store.deleteUpload(result.value.storageKey);
      audit(req, res, 'document.delete', result.value.driverId, result.value.fileName);
    }
    reply(res, result);
  });

  admin.put('/document-types', (req, res) => {
    const input = {
      id: text(req.body?.id, 'ID', { max: 40, optional: true }),
      name: text(req.body?.name, 'Document name', { max: 60 }),
      required: req.body?.required === true,
      hasExpiry: req.body?.hasExpiry === true,
      active: req.body?.active !== false,
    };
    const result = store.mutate((d) => upsertDocumentType(d, input));
    if (result.ok) audit(req, res, input.id ? 'document_type.update' : 'document_type.create', result.value.id, `${result.value.name}${result.value.required ? ' (required)' : ''}${result.value.active ? '' : ' (inactive)'}`);
    reply(res, result);
  });

  admin.post('/drivers/:id/status', (req, res) => {
    const id = String(req.params.id);
    const status = oneOf(req.body?.status, 'account status', ['active', 'deactivated'] as const);
    const result = store.mutate((d) => setDriverAccountStatus(d, id, status));
    if (result.ok) {
      audit(req, res, status === 'active' ? 'driver.activate' : 'driver.deactivate', id);
      if (status === 'deactivated') {
        store.deleteSessionsForUser(result.value.userId);
        closeSockets((c) => c.userId === result.value.userId);
      }
    }
    reply(res, result, (d) => ({ id: d.id }));
  });

  const vehicleInput = (body: Record<string, unknown> | undefined, id: string): Vehicle => ({
    id,
    plateNumber: text(body?.plateNumber, 'Plate number', { max: 20 }),
    cooperativeId: '',
    routeId: text(body?.routeId, 'Route', { max: 60 }),
    variantId: text(body?.variantId, 'Service', { max: 60 }),
    status: oneOf(body?.status, 'status', ['active', 'maintenance', 'inactive'] as const),
    operatorId: text(body?.operatorId, 'Operator', { max: 40, optional: true }) || null,
  });

  const operatorInput = (body: Record<string, unknown> | undefined) => ({
    fullName: text(body?.fullName, 'Operator name', { max: 120 }),
    registrationRef: text(body?.registrationRef, 'Operator record reference', { max: 60, optional: true }),
    contactNumber: text(body?.contactNumber, 'Contact number', { max: 30, optional: true }),
    email: text(body?.email, 'E-mail', { max: 120, optional: true }),
    note: text(body?.note, 'Note', { max: 300, optional: true }),
  });

  const recordInput = (body: Record<string, unknown> | undefined) => ({
    recordType: text(body?.recordType, 'Record type', { max: 80, optional: true }),
    reference: text(body?.reference, 'Reference', { max: 60, optional: true }),
    expiresOn: text(body?.expiresOn, 'Expiration date', { max: 10, optional: true }) || null,
    status: oneOf(body?.status ?? 'pending', 'verification status', ['pending', 'verified', 'rejected'] as const),
    note: text(body?.note, 'Note', { max: 300, optional: true }),
  });

  /** Register a jeepney with its operator, primary driver and supporting records in ONE transaction. */
  admin.post('/vehicles', (req, res) => {
    const v = vehicleInput(req.body, text(req.body?.id, 'Unit number', { max: 20 }));
    const records = Array.isArray(req.body?.records) ? (req.body.records as Record<string, unknown>[]) : [];
    if (records.length > 10) throw new BadInput('Add at most 10 supporting records at registration.');
    const input = {
      vehicle: v,
      newOperator: req.body?.newOperator ? operatorInput(req.body.newOperator) : null,
      primaryDriverId: text(req.body?.primaryDriverId, 'Primary driver', { max: 20, optional: true }) || null,
      assignmentEffectiveDate: text(req.body?.assignmentEffectiveDate, 'Assignment effective date', { max: 10, optional: true }) || null,
      records: records.map(recordInput),
    };
    const result = store.mutate((d, now) => registerVehicle(d, input, now));
    if (result.ok) {
      const after = store.db.vehicles.find((x) => x.id === result.value.id);
      const driver = store.db.drivers.find((x) => x.vehicleId === result.value.id);
      if (input.newOperator) audit(req, res, 'operator.create', after?.operatorId ?? null, input.newOperator.fullName);
      audit(
        req,
        res,
        'vehicle.create',
        result.value.id,
        `${result.value.routeId}/${result.value.variantId}; operator=${after?.operatorId ?? 'not recorded'}; primary driver=${driver?.id ?? 'none'}; records=${input.records.filter((r) => r.recordType).length}`,
      );
    }
    reply(res, result, (x) => ({ id: x.id }));
  });

  admin.put('/vehicles/:id', (req, res) => {
    const v = vehicleInput(req.body, String(req.params.id));
    // Send `primaryDriverId` (null = none) only to change the primary driver.
    const changeDriver = !!req.body && 'primaryDriverId' in req.body;
    const primaryDriverId = changeDriver ? text(req.body.primaryDriverId, 'Primary driver', { max: 20, optional: true }) || null : undefined;
    const effective = text(req.body?.assignmentEffectiveDate, 'Assignment effective date', { max: 10, optional: true }) || null;
    const before = store.db.drivers.find((d) => d.vehicleId === v.id)?.id ?? null;
    const result = store.mutate((d, now) => {
      const r = upsertVehicle(d, v, false);
      if (!r.ok || primaryDriverId === undefined) return r;
      const a = assignPrimaryDriver(d, r.value.id, primaryDriverId, effective, now);
      return a.ok ? r : { ok: false as const, error: a.error, code: a.code };
    });
    if (result.ok) {
      const after = store.db.drivers.find((d) => d.vehicleId === v.id)?.id ?? null;
      audit(
        req,
        res,
        'vehicle.update',
        result.value.id,
        `status=${result.value.status}; route=${result.value.routeId}; operator=${result.value.operatorId ?? 'not recorded'}${before !== after ? `; primary driver ${before ?? 'none'} -> ${after ?? 'none'}` : ''}`,
      );
    }
    reply(res, result, (x) => ({ id: x.id }));
  });

  /* ---- Registered operators (records only: operators have no login) ---- */

  admin.post('/operators', (req, res) => {
    const input = { id: '', ...operatorInput(req.body), cooperativeId: text(req.body?.cooperativeId, 'Cooperative', { max: 60 }), status: 'active' as const };
    const result = store.mutate((d, now) => upsertOperator(d, input, now));
    if (result.ok) audit(req, res, 'operator.create', result.value.id, result.value.fullName);
    reply(res, result, (o) => ({ id: o.id }));
  });

  admin.put('/operators/:id', (req, res) => {
    const input = {
      id: String(req.params.id),
      ...operatorInput(req.body),
      cooperativeId: text(req.body?.cooperativeId, 'Cooperative', { max: 60 }),
      status: oneOf(req.body?.status, 'status', ['active', 'inactive'] as const),
    };
    const result = store.mutate((d, now) => upsertOperator(d, input, now));
    if (result.ok) audit(req, res, 'operator.update', result.value.id, `${result.value.fullName}; status=${result.value.status}`);
    reply(res, result, (o) => ({ id: o.id }));
  });

  /* ---- Temporary substitute drivers ---- */

  admin.post('/authorizations', (req, res) => {
    const input = {
      vehicleId: text(req.body?.vehicleId, 'Jeepney', { max: 20 }),
      substituteDriverId: text(req.body?.substituteDriverId, 'Substitute driver', { max: 20 }),
      reason: text(req.body?.reason, 'Replacement reason', { max: 300 }),
      startsAt: number(req.body?.startsAt, 'Start of authorisation', 0, 8.64e15),
      endsAt: number(req.body?.endsAt, 'End of authorisation', 0, 8.64e15),
    };
    const { user } = loc(res);
    const result = store.mutate((d, now) => createDriverAuthorization(d, input, user.login, now));
    if (result.ok) {
      const a = result.value;
      audit(req, res, 'driver.substitute_authorize', a.vehicleId, `${a.substituteDriverId} replaces ${a.primaryDriverId ?? 'none'}; ${new Date(a.startsAt).toISOString()} - ${new Date(a.endsAt).toISOString()}; ${a.reason}`);
    }
    reply(res, result, (a) => ({ id: a.id }));
  });

  admin.post('/authorizations/:id/revoke', (req, res) => {
    const { user } = loc(res);
    const result = store.mutate((d, now) => revokeDriverAuthorization(d, String(req.params.id), user.login, now));
    if (result.ok) audit(req, res, 'driver.substitute_revoke', result.value.vehicleId, result.value.substituteDriverId);
    reply(res, result, (a) => ({ id: a.id }));
  });

  /* ---- Jeepney supporting records (optional private scan, like driver documents) ---- */

  admin.post('/vehicles/:id/records', (req, res) => {
    const vehicleId = String(req.params.id);
    const input = recordInput(req.body);
    let file: { fileName: string; mimeType: (typeof DOCUMENT_MIME_TYPES)[number]; sizeBytes: number; storageKey: string } | null = null;
    if (req.body?.dataBase64) {
      const mimeType = oneOf(req.body?.mimeType, 'file type (PDF, PNG or JPEG)', DOCUMENT_MIME_TYPES);
      const base64 = text(req.body?.dataBase64, 'File', { max: 7_200_000 });
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) throw new BadInput('The file could not be read.');
      const data = Buffer.from(base64, 'base64');
      if (data.length === 0 || data.length > MAX_DOCUMENT_BYTES) throw new BadInput('The file must be smaller than 5 MB.');
      if (!MAGIC[mimeType](data)) throw new BadInput('The file content does not match its type. Upload a PDF, PNG or JPEG file.');
      file = { fileName: text(req.body?.fileName, 'File name', { max: 200 }), mimeType, sizeBytes: data.length, storageKey: store.saveUpload(data) };
    }
    const result = store.mutate((d, now) => addVehicleRecord(d, { ...input, vehicleId, file }, now));
    if (!result.ok && file) store.deleteUpload(file.storageKey);
    if (result.ok) audit(req, res, 'vehicle_record.create', vehicleId, `${result.value.recordType}${file ? ` (${result.value.fileName})` : ''}`);
    reply(res, result, (r) => ({ id: r.id }));
  });

  admin.patch('/vehicle-records/:recId', (req, res) => {
    const input = recordInput(req.body);
    const result = store.mutate((d, now) => updateVehicleRecord(d, String(req.params.recId), input, now));
    if (result.ok) audit(req, res, `vehicle_record.${input.status === 'verified' ? 'verify' : input.status === 'rejected' ? 'reject' : 'update'}`, result.value.vehicleId, result.value.recordType);
    reply(res, result);
  });

  admin.delete('/vehicle-records/:recId', (req, res) => {
    const result = store.mutate((d) => deleteVehicleRecord(d, String(req.params.recId)));
    if (result.ok) {
      if (result.value.storageKey) store.deleteUpload(result.value.storageKey);
      audit(req, res, 'vehicle_record.delete', result.value.vehicleId, result.value.recordType);
    }
    reply(res, result);
  });

  admin.get('/vehicle-records/:recId/file', (req, res) => {
    const rec = store.db.vehicleRecords.find((r) => r.id === String(req.params.recId));
    const file = rec?.storageKey ? store.uploadPath(rec.storageKey) : null;
    if (!rec || !file || !rec.mimeType) return res.status(404).json({ ok: false, error: 'File not found.', code: 'not_found' });
    audit(req, res, 'vehicle_record.view', rec.vehicleId, rec.fileName ?? rec.recordType);
    res.setHeader('Content-Type', rec.mimeType);
    res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="${(rec.fileName ?? 'record').replace(/"/g, '')}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.sendFile(file);
  });

  admin.put('/routes/:routeId/variants', (req, res) => {
    const routeId = String(req.params.routeId);
    const out = parseDepartureList(text(req.body?.outbound, 'Outbound departures', { max: 500, optional: true }));
    const inb = parseDepartureList(text(req.body?.inbound, 'Inbound departures', { max: 500, optional: true }));
    if (!out.ok) return res.status(422).json({ ok: false, error: `Outbound: ${out.error}`, code: 'validation' });
    if (!inb.ok) return res.status(422).json({ ok: false, error: `Inbound: ${inb.error}`, code: 'validation' });
    const variant = {
      id: text(req.body?.id, 'Service ID', { max: 60, optional: true }),
      routeId,
      name: text(req.body?.name, 'Service name', { max: 80 }).trim(),
      isRural: req.body?.isRural === true,
      note: text(req.body?.note, 'Note', { max: 300, optional: true }).trim(),
      operatingDays: text(req.body?.operatingDays, 'Operating days', { max: 80, optional: true }).trim(),
      departures: { outbound: out.value, inbound: inb.value },
    };
    const result = store.mutate((d) => upsertVariant(d, routeId, variant));
    if (result.ok) audit(req, res, variant.id ? 'route_variant.update' : 'route_variant.create', routeId, variant.name);
    reply(res, result);
  });

  admin.post('/violations', (req, res) => {
    const v: Violation = {
      id: text(req.body?.id, 'ID', { max: 40, optional: true }),
      date: text(req.body?.date, 'Date', { max: 10 }),
      driverId: text(req.body?.driverId, 'Driver', { max: 20, optional: true }) || null,
      vehicleId: text(req.body?.vehicleId, 'Jeepney', { max: 20, optional: true }) || null,
      type: text(req.body?.type, 'Violation type', { max: 80 }).trim(),
      description: text(req.body?.description, 'Supporting information', { max: 1000, optional: true }).trim(),
      status: oneOf(req.body?.status, 'status', ['open', 'under_review', 'resolved'] as const),
      recordedAt: 0,
    };
    if (v.driverId && !store.db.drivers.some((d) => d.id === v.driverId)) throw new BadInput('Selected driver not found.');
    if (v.vehicleId && !store.db.vehicles.some((x) => x.id === v.vehicleId)) throw new BadInput('Selected jeepney not found.');
    const result = store.mutate((d, now) => upsertViolation(d, v, now));
    if (result.ok) audit(req, res, v.id ? 'violation.update' : 'violation.create', v.driverId ?? v.vehicleId, `${v.type} (${v.status})`);
    reply(res, result);
  });

  admin.patch('/cooperatives/:id', (req, res) => {
    const input = {
      id: String(req.params.id),
      name: text(req.body?.name, 'Cooperative name', { max: 120 }),
      chairmanName: text(req.body?.chairmanName, 'Chairman', { max: 120, optional: true }) || null,
      contactNumber: text(req.body?.contactNumber, 'Contact number', { max: 30, optional: true }) || null,
    };
    const result = store.mutate((d) => updateCooperative(d, input));
    if (result.ok) audit(req, res, 'cooperative.update', input.id, `chairman=${input.chairmanName ?? 'not recorded'}`);
    reply(res, result);
  });

  admin.put('/settings', (req, res) => {
    const patch = (req.body ?? {}) as Partial<SystemSettings>;
    const result = store.mutate((d) => updateSettings(d, patch));
    if (result.ok) audit(req, res, 'settings.update', null, JSON.stringify(patch).slice(0, 400));
    reply(res, result);
  });

  admin.post('/notifications/read', (req, res) => {
    const ids = idList(req.body?.ids);
    reply(res, store.mutate((d) => markAdminNotificationsRead(d, ids)));
  });

  admin.get('/audit', (req, res) => {
    res.json({ ok: true, value: store.listAudit(Number(req.query.limit) || 200) });
  });

  admin.post('/evaluation/refresh-sample-trips', (req, res) => {
    if (!config.evaluationMode) return res.status(403).json({ ok: false, error: 'Evaluation tools are disabled on this server.', code: 'forbidden' });
    const result = store.mutate((d, now) => {
      const n = refreshSampleTrips(d, now, 'all');
      return n ? { ok: true as const, value: n } : { ok: false as const, error: 'Sample jeepneys are not available (sample data disabled or vehicles changed).', code: 'state' };
    });
    if (result.ok) audit(req, res, 'evaluation.refresh_sample_trips', null, `${result.value} sample trips restarted`);
    reply(res, result, (n) => ({ created: n }));
  });
  app.use('/api/admin', admin);

  app.use('/api', (_req, res) => res.status(404).json({ ok: false, error: 'Not found.', code: 'not_found' }));

  // Errors: validation problems become 400s; anything else is logged and hidden from the client.
  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    void _next;
    if (err instanceof BadInput) return res.status(400).json({ ok: false, error: err.message, code: 'validation' });
    if ((err as { type?: string })?.type === 'entity.parse.failed') return res.status(400).json({ ok: false, error: 'Malformed request.', code: 'validation' });
    if ((err as { type?: string })?.type === 'entity.too.large') return res.status(413).json({ ok: false, error: 'Request too large.', code: 'validation' });
    console.error('[RideDar] Unhandled API error', err);
    res.status(500).json({ ok: false, error: 'Something went wrong on the server. Please try again.', code: 'server' });
  });

  /* -------------------------------- real-time updates -------------------------------- */

  interface Client {
    ws: WebSocket;
    portal: Portal;
    userId: string;
    token: string;
    tokenHash: string;
    alive: boolean;
  }
  const clients = new Set<Client>();
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });

  function closeSockets(match: (c: Client) => boolean) {
    for (const c of clients) if (match(c)) c.ws.close(4001, 'session ended');
  }
  function closeAllSockets() {
    closeSockets(() => true);
  }

  let pending: NodeJS.Timeout | null = null;
  const unsubscribe = store.onChange(() => {
    if (pending) return;
    pending = setTimeout(() => {
      pending = null;
      const msg = JSON.stringify({ type: 'changed', at: Date.now() });
      for (const c of clients) if (c.ws.readyState === c.ws.OPEN) c.ws.send(msg);
    }, 150);
  });

  const heartbeat = setInterval(() => {
    for (const c of clients) {
      if (!c.alive) {
        c.ws.terminate();
        continue;
      }
      c.alive = false;
      c.ws.ping();
    }
  }, 30_000);
  heartbeat.unref();

  function attachWebSockets(server: Server) {
    server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const m = url.pathname.match(/^\/api\/(commuter|driver|admin)\/ws$/);
      if (!m) return; // not ours (e.g. Vite's hot-reload socket)
      const portal = m[1] as Portal;
      const reject = (code: number, msg: string) => {
        socket.write(`HTTP/1.1 ${code} ${msg}\r\nConnection: close\r\n\r\n`);
        socket.destroy();
      };
      // Reject cross-site WebSocket hijacking.
      const origin = req.headers.origin;
      try {
        if (origin && new URL(origin).host !== req.headers.host) return reject(403, 'Forbidden');
      } catch {
        return reject(403, 'Forbidden');
      }
      const token = parseCookies(req)[COOKIE_NAME[portal]] ?? '';
      const session = token ? store.getSession(token, portal) : null;
      const user = session && store.db.users.find((u) => u.id === session.userId);
      if (!session || !user || user.role !== portal || user.accountStatus !== 'active') return reject(401, 'Unauthorized');
      wss.handleUpgrade(req, socket, head, (ws) => {
        const client: Client = { ws, portal, userId: user.id, token, tokenHash: session.tokenHash, alive: true };
        clients.add(client);
        ws.on('pong', () => (client.alive = true));
        ws.on('close', () => clients.delete(client));
        ws.on('error', () => clients.delete(client));
        ws.on('message', () => {}); // clients do not send commands over the socket
        ws.send(JSON.stringify({ type: 'hello', at: Date.now() }));
      });
    });
  }

  /* -------------------------------- background jobs -------------------------------- */

  // Expire waiting signals and share links, warn about lost GPS.
  const housekeeping = setInterval(() => {
    store.mutate((d, now) => {
      let n = runHousekeeping(d, now);
      if (config.evaluationMode) n += refreshSampleTrips(d, now, 'stale');
      return n > 0 ? { ok: true, value: n } : { ok: false, error: 'nothing to do' };
    });
    for (const l of Object.values(limits)) l.sweep();
  }, 5_000);
  housekeeping.unref();
  const sessionSweep = setInterval(() => store.purgeExpiredSessions(), 15 * 60_000);
  sessionSweep.unref();

  // Evaluation mode: make sure the sample jeepneys have current simulated trips after a restart.
  if (config.evaluationMode) store.mutate((d, now) => {
    const n = refreshSampleTrips(d, now, 'startup');
    return n > 0 ? { ok: true, value: n } : { ok: false, error: 'nothing to do' };
  });

  return {
    app,
    store,
    attachWebSockets,
    close() {
      clearInterval(housekeeping);
      clearInterval(heartbeat);
      clearInterval(sessionSweep);
      unsubscribe();
      closeAllSockets();
      wss.close();
      store.close();
    },
  };
}

