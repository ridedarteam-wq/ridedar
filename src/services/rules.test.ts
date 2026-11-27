import { describe, expect, it } from 'vitest';
import { createSeedDatabase, refreshSampleTrips, SAMPLE_CREDENTIALS, SCHEMA_VERSION } from '../data/seed';
import { migrateDatabase } from '../data/migrations';
import { pointAlong } from '../lib/geo';
import { computeLegTotals, lccArrivals, toCsv } from '../lib/reports';
import { MINUTE } from '../lib/time';
import { directedPath, displayStatus, estimateEta, openTripsFor } from '../lib/trips';
import type { AppDatabase, LngLat, Trip } from '../types';
import {
  type PasswordHasher,
  activateTrip,
  changePassword,
  activeSignalsForTrip,
  authenticate,
  completeWaitingSignal,
  checkWaitingEligibility,
  createShare,
  createWaitingSignal,
  endTrip,
  registerCommuter,
  resolveShare,
  runHousekeeping,
  startTrip,
  stopShare,
  updateSettings,
} from './rules';

const NOW = new Date('2026-11-25T10:00:00+08:00').getTime();
/** Fast, NON-secure hasher for unit tests only (the server uses scrypt; see server/security.ts). */
const testHasher: PasswordHasher = { hash: (p) => `test:${p}`, verify: (p, h) => h === `test:${p}` };
const fresh = (): AppDatabase => createSeedDatabase(NOW, { hash: testHasher.hash, admin: { login: 'admin', password: 'admin123' }, sampleData: true });
const SIM = { allowSimulatedLocation: true };

/** A point on J-014's outbound path ahead of the vehicle. */
function aheadOfJ014(db: AppDatabase): LngLat {
  const route = db.routes.find((r) => r.id === 'san-fernando')!;
  return pointAlong(directedPath(route, 'outbound'), 0.8);
}

describe('inbound / outbound separation', () => {
  it('lists only trips of the requested direction', () => {
    const db = fresh();
    const outbound = openTripsFor(db, 'san-fernando', 'outbound');
    const inbound = openTripsFor(db, 'san-fernando', 'inbound');
    expect(outbound.map((t) => t.vehicleId)).toEqual(['J-014']);
    expect(inbound.map((t) => t.vehicleId)).toEqual(['J-016']);
    expect(outbound.every((t) => t.direction === 'outbound')).toBe(true);
    expect(inbound.every((t) => t.direction === 'inbound')).toBe(true);
  });

  it('does not mix routes and excludes completed trips', () => {
    const db = fresh();
    const minInbound = openTripsFor(db, 'minalabac', 'inbound');
    expect(minInbound.map((t) => t.vehicleId)).toEqual(['J-023']); // J-022 completed -> excluded
    expect(openTripsFor(db, 'pamplona', 'outbound')).toEqual([]);
  });
});

describe('authentication', () => {
  it('registers a commuter and logs in; rejects duplicates and weak passwords', () => {
    const db = fresh();
    const r = registerCommuter(db, { fullName: 'Ana Test', email: 'ana@test.ph', phone: '09171234567', password: 'secret123' }, NOW, testHasher);
    expect(r.ok).toBe(true);
    expect(authenticate(db, 'commuter', 'ANA@test.ph', 'secret123', testHasher).ok).toBe(true);
    expect(registerCommuter(db, { fullName: 'Ana', email: 'ana@test.ph', phone: '', password: 'secret123' }, NOW, testHasher).ok).toBe(false);
    expect(registerCommuter(db, { fullName: 'Bo', email: 'bo@test.ph', phone: '', password: 'short' }, NOW, testHasher).ok).toBe(false);
  });

  it('roles are separate: a commuter login cannot authenticate as driver', () => {
    const db = fresh();
    expect(authenticate(db, 'driver', SAMPLE_CREDENTIALS.commuter.login, SAMPLE_CREDENTIALS.commuter.password, testHasher).ok).toBe(false);
    expect(authenticate(db, 'driver', 'drv-014', 'driver123', testHasher).ok).toBe(true);
    expect(authenticate(db, 'admin', 'admin', 'admin123', testHasher).ok).toBe(true);
  });
});

describe("I'm Waiting signals", () => {
  it('creates a signal linked to the trip and notifies ONLY that trip driver', () => {
    const db = fresh();
    const before = db.userNotifications.length;
    const r = createWaitingSignal(db, { commuterId: 'U-COM-1', tripId: 'TRP-2001', coordinates: aheadOfJ014(db), accuracy: 20, locationSource: 'device' as const }, NOW, SIM);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.tripId).toBe('TRP-2001');
    expect(r.value.driverId).toBe('DRV-014');
    expect(r.value.vehicleId).toBe('J-014');
    expect(r.value.direction).toBe('outbound');
    expect(r.value.expiresAt).toBe(NOW + db.settings.waitingSignalTtlMin * MINUTE);
    const added = db.userNotifications.slice(0, db.userNotifications.length - before);
    expect(added).toHaveLength(1);
    expect(added[0].userId).toBe('U-DRV-014');
    expect(added[0].title).toBe('Commuter Waiting Nearby');
    expect(added[0].body).toMatch(/^A commuter has sent a waiting signal along your route\. Area: Near /);
    expect(activeSignalsForTrip(db, 'TRP-2001', NOW)).toHaveLength(2); // seeded + new
  });

  it('prevents duplicates and rate-limits, allows cancellation', () => {
    const db = fresh();
    const input = { commuterId: 'U-COM-1', tripId: 'TRP-2001', coordinates: aheadOfJ014(db), accuracy: 20, locationSource: 'device' as const };
    const first = createWaitingSignal(db, input, NOW, SIM);
    expect(first.ok).toBe(true);
    const dup = createWaitingSignal(db, input, NOW + 1000, SIM);
    expect(dup.ok === false && dup.code).toBe('duplicate');
    if (!first.ok) return;
    expect(completeWaitingSignal(db, 'U-COM-1', first.value.id, NOW + 2000).ok).toBe(true);
    const tooSoon = createWaitingSignal(db, input, NOW + 10_000, SIM);
    expect(tooSoon.ok === false && tooSoon.code).toBe('rate_limited');
    expect(createWaitingSignal(db, input, NOW + 61_000, SIM).ok).toBe(true);
  });

  it('rejects inactive/completed trips, poor accuracy, off-route locations, and passed vehicles', () => {
    const db = fresh();
    const on = aheadOfJ014(db);
    const completed = createWaitingSignal(db, { commuterId: 'U-COM-1', tripId: 'TRP-1006', coordinates: on, accuracy: 20, locationSource: 'device' as const }, NOW, SIM);
    expect(completed.ok === false && completed.code).toBe('inactive');
    expect(checkWaitingEligibility(db, 'TRP-2001', on, 900, NOW).eligible).toBe(false);
    expect(checkWaitingEligibility(db, 'TRP-2001', [121.0, 14.6], 10, NOW).eligible).toBe(false); // Manila
    const route = db.routes.find((r) => r.id === 'san-fernando')!;
    const behind = pointAlong(directedPath(route, 'outbound'), 0.01);
    const e = checkWaitingEligibility(db, 'TRP-2001', behind, 10, NOW);
    expect(e.eligible).toBe(false);
    expect(e.reasons.join(' ')).toMatch(/already passed/);
  });

  it('requires a logged-in commuter account', () => {
    const db = fresh();
    const r = createWaitingSignal(db, { commuterId: 'U-DRV-014', tripId: 'TRP-2001', coordinates: aheadOfJ014(db), accuracy: 20, locationSource: 'device' as const }, NOW, SIM);
    expect(r.ok === false && r.code).toBe('auth');
  });

  it('expires old signals in housekeeping', () => {
    const db = fresh();
    runHousekeeping(db, NOW + 30 * MINUTE);
    expect(db.waitingSignals.find((w) => w.id === 'WS-SEED1')!.status).toBe('expired');
    expect(activeSignalsForTrip(db, 'TRP-2001', NOW + 30 * MINUTE)).toHaveLength(0);
  });
});

describe('driver trip lifecycle', () => {
  it('blocks conflicting trips and requires a direction', () => {
    const db = fresh();
    const r = activateTrip(db, 'DRV-014', 'inbound', NOW);
    expect(r.ok === false && r.code).toBe('conflict');
  });

  it('activate -> start -> end records timestamps, closes signals, saves history and arrival', () => {
    const db = fresh();
    const act = activateTrip(db, 'DRV-008', 'inbound', NOW);
    expect(act.ok).toBe(true);
    if (!act.ok) return;
    expect(act.value.lifecycle).toBe('available');
    const st = startTrip(db, 'DRV-008', act.value.id, 'simulated', NOW + MINUTE);
    expect(st.ok && st.value.startedAt).toBe(NOW + MINUTE);
    expect(db.adminNotifications[0].type).toBe('departure');

    const route = db.routes.find((r) => r.id === 'pamplona')!;
    const near = pointAlong(directedPath(route, 'inbound'), 0.7);
    const ws = createWaitingSignal(db, { commuterId: 'U-COM-1', tripId: act.value.id, coordinates: near, accuracy: 20, locationSource: 'device' as const }, NOW + 2 * MINUTE, SIM);
    expect(ws.ok).toBe(true);

    const end = endTrip(db, 'DRV-008', act.value.id, NOW + 40 * MINUTE);
    expect(end.ok && end.value.closedSignals).toBe(1);
    const trip = db.trips.find((t) => t.id === act.value.id)!;
    expect(trip.lifecycle).toBe('completed');
    expect(trip.endedAt).toBe(NOW + 40 * MINUTE);
    expect(trip.gpsMode).toBeNull();
    expect(activeSignalsForTrip(db, trip.id, NOW + 40 * MINUTE)).toHaveLength(0);
    expect(db.adminNotifications[0].type).toBe('arrival');
    const arrivals = lccArrivals(db, NOW + 52 * MINUTE);
    expect(arrivals[0].vehicleId).toBe('J-008');
    expect(arrivals[0].minutesSinceArrival).toBe(12);
    expect(arrivals[0].returnTrip.kind).toBe('not_confirmed');
  });

  it('a second end attempt fails (no double counting)', () => {
    const db = fresh();
    expect(endTrip(db, 'DRV-014', 'TRP-2001', NOW).ok).toBe(true);
    expect(endTrip(db, 'DRV-014', 'TRP-2001', NOW + 1).ok).toBe(false);
  });
});

describe('trip legs vs full rounds', () => {
  const leg = (id: string, dir: 'outbound' | 'inbound', start: number, end: number, vehicleId = 'J-1', routeId = 'r'): Trip => ({
    id, vehicleId, driverId: 'D', routeId, variantId: 'v', direction: dir, lifecycle: 'completed',
    activatedAt: start, startedAt: start, endedAt: end, gpsMode: null, lastLocation: null,
  });

  it('counts a matched outbound+inbound pair as one round', () => {
    const t = computeLegTotals([leg('a', 'outbound', 0, 10), leg('b', 'inbound', 20, 30)]);
    expect(t).toMatchObject({ legs: 2, rounds: 1 });
  });

  it('does NOT divide by two: two same-direction legs are not a round', () => {
    const t = computeLegTotals([leg('a', 'outbound', 0, 10), leg('b', 'outbound', 20, 30)]);
    expect(t).toMatchObject({ legs: 2, rounds: 0 });
  });

  it('three legs O,I,O = 1 round + 1 unpaired; four legs O,I,O,I = 2 rounds', () => {
    expect(computeLegTotals([leg('a', 'outbound', 0, 1), leg('b', 'inbound', 2, 3), leg('c', 'outbound', 4, 5)])).toMatchObject({ legs: 3, rounds: 1, unpairedTripIds: ['c'] });
    expect(computeLegTotals([leg('a', 'outbound', 0, 1), leg('b', 'inbound', 2, 3), leg('c', 'outbound', 4, 5), leg('d', 'inbound', 6, 7)]).rounds).toBe(2);
  });

  it('does not pair across vehicles or routes, or overlapping legs', () => {
    expect(computeLegTotals([leg('a', 'outbound', 0, 10, 'J-1'), leg('b', 'inbound', 20, 30, 'J-2')]).rounds).toBe(0);
    expect(computeLegTotals([leg('a', 'outbound', 0, 10, 'J-1', 'r1'), leg('b', 'inbound', 20, 30, 'J-1', 'r2')]).rounds).toBe(0);
    expect(computeLegTotals([leg('a', 'outbound', 0, 10), leg('b', 'inbound', 5, 30)]).rounds).toBe(0);
  });

  it('inbound-first days also pair (municipality-based units)', () => {
    expect(computeLegTotals([leg('a', 'inbound', 0, 10), leg('b', 'outbound', 20, 30)]).rounds).toBe(1);
  });
});

describe('status derivation', () => {
  it('stale GPS is shown as GPS Unavailable, never as live, and gives no ETA', () => {
    const db = fresh();
    const trip = db.trips.find((t) => t.id === 'TRP-2004')!;
    const route = db.routes.find((r) => r.id === trip.routeId)!;
    expect(displayStatus(trip, route, NOW, db.settings)).toBe('gps_unavailable');
    expect(estimateEta(trip, route, NOW, db.settings)).toBeNull();
  });

  it('approaching / available / in transit derive from position', () => {
    const db = fresh();
    const get = (id: string) => {
      const t = db.trips.find((x) => x.id === id)!;
      return displayStatus(t, db.routes.find((r) => r.id === t.routeId)!, NOW, db.settings);
    };
    expect(get('TRP-2005')).toBe('approaching');
    expect(get('TRP-2003')).toBe('available');
    expect(get('TRP-2001')).toBe('in_transit');
  });

  it('LCC arrival: "arrived 12 min ago" is computed from the recorded arrival', () => {
    const db = fresh();
    const a = lccArrivals(db, NOW).find((x) => x.vehicleId === 'J-022')!;
    expect(a.minutesSinceArrival).toBe(12);
    expect(a.actualArrivalAt).toBe(NOW - 12 * MINUTE);
    expect(a.returnTrip.kind).toBe('not_confirmed');
  });
});

describe('trusted contact sharing', () => {
  it('creates, resolves, stops and expires share links', () => {
    const db = fresh();
    const r = createShare(db, { commuterId: 'U-COM-1', tripId: 'TRP-2001', contactLabel: 'Mama', fields: { tripDetails: true, vehicleLocation: true, myLocation: false, eta: true }, commuterLocation: null, durationMin: 30 }, NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.token).toMatch(/^[0-9a-f]{32}$/);
    expect(resolveShare(db, r.value.token, NOW + MINUTE).ok).toBe(true);
    expect(resolveShare(db, r.value.token, NOW + 31 * MINUTE).ok).toBe(false);
    stopShare(db, 'U-COM-1', r.value.id);
    const stopped = resolveShare(db, r.value.token, NOW + MINUTE);
    expect(stopped.ok === false && stopped.code).toBe('stopped');
    expect(resolveShare(db, 'nope', NOW).ok).toBe(false);
  });

  it('refuses to share location without a permitted location', () => {
    const db = fresh();
    const r = createShare(db, { commuterId: 'U-COM-1', tripId: 'TRP-2001', contactLabel: '', fields: { tripDetails: true, vehicleLocation: false, myLocation: true, eta: false }, commuterLocation: null, durationMin: 30 }, NOW);
    expect(r.ok).toBe(false);
  });
});

describe('csv export', () => {
  it('escapes quotes and neutralises formulas', () => {
    expect(toCsv([['a,b', '=1+1', 'x"y']])).toBe('"a,b",\'=1+1,"x""y"');
  });
});

describe('server-side safeguards', () => {
  it('refuses simulated commuter locations unless evaluation mode allows them', () => {
    const db = fresh();
    const input = { commuterId: 'U-COM-1', tripId: 'TRP-2001', coordinates: aheadOfJ014(db), accuracy: 20, locationSource: 'simulated' as const };
    const refused = createWaitingSignal(db, input, NOW, { allowSimulatedLocation: false });
    expect(refused.ok === false && refused.code).toBe('simulated_disabled');
    const accepted = createWaitingSignal(db, input, NOW, SIM);
    expect(accepted.ok && accepted.value.locationSource).toBe('simulated');
  });

  it('requires the current password and a strong new one; clears the temporary-password flag', () => {
    const db = fresh();
    const user = db.users.find((u) => u.login === 'DRV-014')!;
    user.mustChangePassword = true;
    expect(changePassword(db, user.id, 'wrong', 'Newpass123', testHasher).ok).toBe(false);
    expect(changePassword(db, user.id, 'driver123', 'short', testHasher).ok).toBe(false);
    expect(changePassword(db, user.id, 'driver123', 'Newpass123', testHasher).ok).toBe(true);
    expect(user.mustChangePassword).toBe(false);
    expect(authenticate(db, 'driver', 'DRV-014', 'Newpass123', testHasher).ok).toBe(true);
  });

  it('keeps system settings within safe bounds', () => {
    const db = fresh();
    expect(updateSettings(db, { waitingSignalTtlMin: 0 }).ok).toBe(false);
    expect(updateSettings(db, { maxDistanceFromRouteKm: 500 }).ok).toBe(false);
    expect(updateSettings(db, { staleGpsAfterSec: 400 }).ok).toBe(false); // must stay below "unavailable" (300)
    expect(updateSettings(db, { waitingSignalTtlMin: 30 }).ok).toBe(true);
  });

  it('restarts only stale sample trips in the background, all of them on request', () => {
    const db = fresh();
    expect(refreshSampleTrips(db, NOW + 60_000, 'stale')).toBe(0);
    const later = NOW + 3 * 60 * MINUTE;
    const created = refreshSampleTrips(db, later, 'stale');
    expect(created).toBeGreaterThan(0);
    const j014 = db.trips.filter((t) => t.vehicleId === 'J-014' && (t.lifecycle === 'in_transit' || t.lifecycle === 'available'));
    expect(j014).toHaveLength(1); // the old one was cancelled, never duplicated
    // A finished sample trip is COMPLETED (like the driver's End Trip), never 'cancelled'.
    expect(db.trips.find((t) => t.id === 'TRP-2001')!.lifecycle).toBe('completed');
    expect(refreshSampleTrips(db, later + 1000, 'all')).toBe(5);
  });
});

describe('schema migration (v4 → current)', () => {
  it('removes seat capacity, adds driver records, keeps accounts and trips', () => {
    const v4 = fresh() as unknown as Record<string, unknown> & AppDatabase;
    for (const v of v4.vehicles) (v as unknown as Record<string, unknown>).capacity = 22;
    for (const d of v4.drivers) d.contactNumber = '—';
    delete (v4 as Partial<AppDatabase>).vehicleAssignments;
    delete (v4 as Partial<AppDatabase>).documentTypes;
    delete (v4 as Partial<AppDatabase>).driverDocuments;
    const users = v4.users.length;
    const trips = v4.trips.length;
    const db = migrateDatabase(v4, 4);
    expect(db.schemaVersion).toBe(SCHEMA_VERSION);
    expect(db.vehicles.every((v) => !('capacity' in v))).toBe(true);
    expect(db.drivers.every((d) => d.contactNumber === '')).toBe(true);
    expect(db.vehicleAssignments.find((a) => a.driverId === 'DRV-014')).toMatchObject({ vehicleId: 'J-014', endedAt: null });
    expect(db.documentTypes.length).toBeGreaterThan(0);
    expect(db.documentTypes.every((t) => !t.required)).toBe(true); // requirements are set by policy, not assumed
    expect(db.users).toHaveLength(users);
    expect(db.trips).toHaveLength(trips);
  });
});
