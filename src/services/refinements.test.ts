/**
 * Tests for the HCI final refinements:
 *  - live password matching (registration),
 *  - one active waiting request per commuter with controlled replacement,
 *  - arrival-focused LCC monitoring (estimated vs. recorded, no invented ETAs),
 *  - jeepney operators, primary drivers, substitute authorisations and record search.
 */
import { describe, expect, it } from 'vitest';
import { createSeedDatabase, refreshSampleTrips, SAMPLE_RELIEF_DRIVER, SCHEMA_VERSION } from '../data/seed';
import { commuterHistory, tripStatusLabel, waitingStatusLabel } from '../lib/history';
import { migrateDatabase } from '../data/migrations';
import { pointAlong } from '../lib/geo';
import { incomingToLcc, lccArrivals } from '../lib/reports';
import { searchRecords } from '../lib/records';
import { MINUTE } from '../lib/time';
import { directedPath } from '../lib/trips';
import type { AppDatabase, LngLat } from '../types';
import {
  activateTrip,
  activeSignalForCommuter,
  activeSignalsForTrip,
  completeWaitingSignal,
  assignPrimaryDriver,
  authorizationStatus,
  createDriverAuthorization,
  createWaitingSignal,
  currentAuthorizedDriver,
  effectiveAssignment,
  endTrip,
  passwordMatchState,
  registerVehicle,
  revokeDriverAuthorization,
  startTrip,
  upsertOperator,
  upsertVehicle,
} from './rules';

const NOW = new Date('2026-11-25T16:00:00+08:00').getTime();
const fresh = (): AppDatabase => createSeedDatabase(NOW, { hash: (p) => `test:${p}`, admin: { login: 'admin', password: 'admin123' }, sampleData: true });
const SIM = { allowSimulatedLocation: true };
const HOUR = 60 * MINUTE;

function pointOn(db: AppDatabase, routeId: string, direction: 'outbound' | 'inbound', at: number): LngLat {
  const route = db.routes.find((r) => r.id === routeId)!;
  return pointAlong(directedPath(route, direction), at);
}

describe('B. live password match (registration)', () => {
  it('is neutral while the confirmation is empty, then reports match / mismatch', () => {
    expect(passwordMatchState('secret123', '')).toBe('empty');
    expect(passwordMatchState('', '')).toBe('empty');
    expect(passwordMatchState('secret123', 'secret12')).toBe('mismatch');
    expect(passwordMatchState('secret123', 'secret123')).toBe('match');
  });
  it('re-evaluates when the ORIGINAL password changes after a match', () => {
    const confirm = 'secret123';
    expect(passwordMatchState('secret123', confirm)).toBe('match');
    expect(passwordMatchState('secret1234', confirm)).toBe('mismatch');
  });
  it('is independent of the strength rule (a weak pair still "matches")', () => {
    expect(passwordMatchState('abc', 'abc')).toBe('match');
  });
});

describe('C. one active waiting request per commuter', () => {
  it('refuses a second active signal on another jeepney unless replacement is confirmed', () => {
    const db = fresh();
    const j014 = db.trips.find((t) => t.vehicleId === 'J-014' && t.lifecycle === 'in_transit')!;
    const j021 = db.trips.find((t) => t.vehicleId === 'J-021' && t.lifecycle === 'available')!;
    const first = createWaitingSignal(db, { commuterId: 'U-COM-1', tripId: j014.id, coordinates: pointOn(db, 'san-fernando', 'outbound', 0.8), accuracy: 20, locationSource: 'device' }, NOW, SIM);
    expect(first.ok).toBe(true);

    const later = NOW + 2 * MINUTE; // past the 60 s rate limit
    const input = { commuterId: 'U-COM-1', tripId: j021.id, coordinates: pointOn(db, 'minalabac', 'outbound', 0.5), accuracy: 20, locationSource: 'device' as const };
    const refused = createWaitingSignal(db, input, later, SIM);
    expect(refused.ok).toBe(false);
    expect(!refused.ok && refused.code).toBe('active_elsewhere');
    // Not silently cancelled.
    expect(activeSignalForCommuter(db, 'U-COM-1', later)?.vehicleId).toBe('J-014');

    const replaced = createWaitingSignal(db, input, later, { ...SIM, replaceSignalId: first.ok ? first.value.id : '' });
    expect(replaced.ok).toBe(true);
    expect(activeSignalForCommuter(db, 'U-COM-1', later)?.vehicleId).toBe('J-021');
    const old = db.waitingSignals.find((w) => first.ok && w.id === first.value.id)!;
    expect(old.status).toBe('cancelled');
    expect(old.closedReason).toContain('J-021');
    // Only J-021's driver is notified of the new signal.
    expect(db.userNotifications.some((n) => n.userId === 'U-DRV-021' && n.kind === 'waiting_signal')).toBe(true);
  });

  it('closes the active request when the trip ends, so the bar can disappear', () => {
    const db = fresh();
    const j014 = db.trips.find((t) => t.vehicleId === 'J-014' && t.lifecycle === 'in_transit')!;
    createWaitingSignal(db, { commuterId: 'U-COM-1', tripId: j014.id, coordinates: pointOn(db, 'san-fernando', 'outbound', 0.8), accuracy: 20, locationSource: 'device' }, NOW, SIM);
    expect(activeSignalForCommuter(db, 'U-COM-1', NOW)).toBeTruthy();
    expect(endTrip(db, 'DRV-014', j014.id, NOW + MINUTE).ok).toBe(true);
    expect(activeSignalForCommuter(db, 'U-COM-1', NOW + MINUTE)).toBeUndefined();
  });
});

describe('D. incoming jeepneys to LCC (estimates) vs. recorded arrivals (facts)', () => {
  it('lists only open inbound trips, with an ETA only from a live GPS fix', () => {
    const db = fresh();
    const rows = incomingToLcc(db, NOW + 1000);
    expect(rows.map((r) => r.vehicleId).sort()).toEqual(['J-016', 'J-017', 'J-023']);
    const j016 = rows.find((r) => r.vehicleId === 'J-016')!;
    expect(j016.eta.kind).toBe('estimate');
    expect(j016.originMunicipality).toBe('San Fernando');
    expect(j016.operatorName).toBe('Teodoro Belmonte');
    expect(j016.plateNumber).toBe('DEMO-016');
    expect(j016.simulated).toBe(true); // shown as "Simulated GPS", never "Live GPS"
    // J-023's GPS was lost 9 minutes ago: never an invented time.
    const j023 = rows.find((r) => r.vehicleId === 'J-023')!;
    expect(j023.eta).toEqual({ kind: 'unavailable', reason: 'gps_unavailable' });
    expect(j023.status).toBe('gps_unavailable');
    // Soonest estimate first; rows without an estimate last.
    expect(rows[rows.length - 1].vehicleId).toBe('J-023');
  });

  it('marks a stale (not lost) device fix as ETA unavailable', () => {
    const db = fresh();
    const j016 = db.trips.find((t) => t.vehicleId === 'J-016' && t.lifecycle === 'in_transit')!;
    j016.gpsMode = 'device';
    j016.lastLocation = { coordinates: pointOn(db, 'san-fernando', 'inbound', 0.4), accuracy: 15, timestamp: NOW - 2 * MINUTE, source: 'device' };
    const row = incomingToLcc(db, NOW).find((r) => r.vehicleId === 'J-016')!;
    expect(row.freshness).toBe('stale');
    expect(row.eta).toEqual({ kind: 'unavailable', reason: 'gps_stale' });
  });

  it('shows a not-yet-departed inbound trip as "not departed", not with an ETA', () => {
    const db = fresh();
    const r = activateTrip(db, 'DRV-008', 'inbound', NOW);
    expect(r.ok).toBe(true);
    const row = incomingToLcc(db, NOW).find((x) => x.vehicleId === 'J-008')!;
    expect(row.eta).toEqual({ kind: 'unavailable', reason: 'not_departed' });
  });

  it('records arrivals as elapsed time with the next departure not assumed', () => {
    const db = fresh();
    const j022 = lccArrivals(db, NOW).find((a) => a.vehicleId === 'J-022')!;
    expect(j022.minutesSinceArrival).toBe(12);
    expect(j022.returnTrip.kind).toBe('not_confirmed');
    expect(j022.operatorName).toBe('Ernesto Villafuerte');
  });
});

describe('E. jeepney registration with operator, cooperative and primary driver', () => {
  it('links a new operator, the primary driver and supporting records by ID in one step', () => {
    const db = fresh();
    const r = registerVehicle(
      db,
      {
        vehicle: { id: 'J-090', plateNumber: 'abc-1234', cooperativeId: '', routeId: 'pamplona', variantId: 'pam-main', status: 'active', operatorId: null },
        newOperator: { fullName: 'Test Operator', registrationRef: 'OPR-REF-9', contactNumber: '09171234567', email: '', note: '' },
        primaryDriverId: SAMPLE_RELIEF_DRIVER.id,
        assignmentEffectiveDate: '2026-11-25',
        records: [{ recordType: 'Certificate of Registration (CR)', reference: 'CR-1', expiresOn: '2027-06-30', status: 'verified', note: '' }],
      },
      NOW,
    );
    expect(r.ok, !r.ok ? r.error : '').toBe(true);
    const v = db.vehicles.find((x) => x.id === 'J-090')!;
    expect(v.plateNumber).toBe('ABC-1234');
    expect(v.cooperativeId).toBe('coop-pamplona');
    const op = db.operators.find((o) => o.id === v.operatorId)!;
    expect(op).toMatchObject({ fullName: 'Test Operator', cooperativeId: 'coop-pamplona' });
    const driver = db.drivers.find((d) => d.id === SAMPLE_RELIEF_DRIVER.id)!;
    expect(driver.vehicleId).toBe('J-090');
    expect(driver.cooperativeId).toBe('coop-pamplona');
    expect(db.vehicleAssignments.find((a) => a.driverId === driver.id && a.endedAt === null)?.vehicleId).toBe('J-090');
    expect(db.vehicleRecords.filter((x) => x.vehicleId === 'J-090')).toHaveLength(1);
  });

  it('refuses an operator from another cooperative and a driver who already has a jeepney', () => {
    const db = fresh();
    const base = { id: 'J-091', plateNumber: 'XYZ-1', cooperativeId: '', routeId: 'pamplona', variantId: 'pam-main', status: 'active' as const };
    const wrongCoop = upsertVehicle(db, { ...base, operatorId: 'OPR-001' }, true); // OPR-001 is San Fernando
    expect(wrongCoop.ok).toBe(false);
    expect(!wrongCoop.ok && wrongCoop.error).toMatch(/San Fernando Transport Cooperative/);
    const draft = structuredClone(db);
    const busy = registerVehicle(draft, { vehicle: { ...base, operatorId: null }, primaryDriverId: 'DRV-014' }, NOW);
    expect(busy.ok).toBe(false);
    expect(!busy.ok && busy.error).toMatch(/already the primary driver of J-014/);
  });

  it('refuses a future assignment effective date', () => {
    const db = fresh();
    upsertVehicle(db, { id: 'J-092', plateNumber: 'Q-1', cooperativeId: '', routeId: 'pamplona', variantId: 'pam-main', status: 'active', operatorId: null }, true);
    const r = assignPrimaryDriver(db, 'J-092', SAMPLE_RELIEF_DRIVER.id, '2099-01-01', NOW);
    expect(r.ok).toBe(false);
  });

  it('keeps operator references unique and blocks moving an operator with linked units', () => {
    const db = fresh();
    const dup = upsertOperator(db, { id: '', fullName: 'Someone', registrationRef: 'demo-opr-001', contactNumber: '', email: '', cooperativeId: 'coop-pamplona', status: 'active', note: '' }, NOW);
    expect(dup.ok).toBe(false);
    const move = upsertOperator(db, { id: 'OPR-001', fullName: 'Teodoro Belmonte', registrationRef: 'DEMO-OPR-001', contactNumber: '', email: '', cooperativeId: 'coop-pamplona', status: 'active', note: '' }, NOW);
    expect(move.ok).toBe(false);
    expect(!move.ok && move.error).toMatch(/J-014/);
  });
});

describe('G. temporary substitute drivers', () => {
  const authorize = (db: AppDatabase, over: Partial<Parameters<typeof createDriverAuthorization>[1]> = {}) =>
    createDriverAuthorization(db, { vehicleId: 'J-015', substituteDriverId: SAMPLE_RELIEF_DRIVER.id, reason: 'Primary driver on sick leave', startsAt: NOW, endsAt: NOW + 8 * HOUR, ...over }, 'admin', NOW);

  it('makes the substitute the current authorised driver; history keeps original drivers', () => {
    const db = fresh();
    const a = authorize(db);
    expect(a.ok, !a.ok ? a.error : '').toBe(true);
    if (!a.ok) return;
    expect(a.value).toMatchObject({ primaryDriverId: 'DRV-015', cooperativeId: 'coop-san-fernando', operatorId: 'OPR-002', authorizedBy: 'admin' });
    expect(authorizationStatus(a.value, NOW)).toBe('active');
    expect(currentAuthorizedDriver(db, 'J-015', NOW).driver?.id).toBe(SAMPLE_RELIEF_DRIVER.id);
    expect(effectiveAssignment(db, SAMPLE_RELIEF_DRIVER.id, NOW)).toMatchObject({ vehicleId: 'J-015', kind: 'substitute' });

    // The primary driver cannot start trips on the unit meanwhile.
    const blocked = activateTrip(db, 'DRV-015', 'outbound', NOW + MINUTE);
    expect(!blocked.ok && blocked.code).toBe('substituted');

    // The substitute uses their own account: the trip records THEM as the driver.
    const t = activateTrip(db, SAMPLE_RELIEF_DRIVER.id, 'outbound', NOW + MINUTE);
    expect(t.ok).toBe(true);
    if (!t.ok) return;
    expect(t.value).toMatchObject({ vehicleId: 'J-015', driverId: SAMPLE_RELIEF_DRIVER.id, routeId: 'san-fernando', assignmentType: 'substitute', authorizationId: a.value.id });
    expect(startTrip(db, SAMPLE_RELIEF_DRIVER.id, t.value.id, 'simulated', NOW + 2 * MINUTE).ok).toBe(true);

    // Cannot end the authorisation while the substitute is mid-trip.
    expect(revokeDriverAuthorization(db, a.value.id, 'admin', NOW + 3 * MINUTE).ok).toBe(false);
    expect(endTrip(db, SAMPLE_RELIEF_DRIVER.id, t.value.id, NOW + 30 * MINUTE).ok).toBe(true);
    const revoked = revokeDriverAuthorization(db, a.value.id, 'admin', NOW + 31 * MINUTE);
    expect(revoked.ok).toBe(true);
    expect(authorizationStatus(db.driverAuthorizations[0], NOW + 32 * MINUTE)).toBe('revoked');

    // Back to the primary driver; the completed trip still names the substitute.
    expect(currentAuthorizedDriver(db, 'J-015', NOW + 32 * MINUTE).driver?.id).toBe('DRV-015');
    expect(activateTrip(db, 'DRV-015', 'outbound', NOW + 33 * MINUTE).ok).toBe(true);
    expect(db.trips.find((x) => x.id === t.value.id)!.driverId).toBe(SAMPLE_RELIEF_DRIVER.id);
  });

  it('refuses overlaps, past starts, missing reasons and units with an active trip', () => {
    const db = fresh();
    expect(authorize(db).ok).toBe(true);
    expect(authorize(db, { substituteDriverId: 'DRV-018' }).ok).toBe(false); // same unit, overlapping
    expect(authorize(db, { vehicleId: 'J-018' }).ok).toBe(false); // same substitute, overlapping
    expect(authorize(db, { vehicleId: 'J-018', substituteDriverId: 'DRV-008', startsAt: NOW - 2 * HOUR }).ok).toBe(false);
    expect(authorize(db, { vehicleId: 'J-018', substituteDriverId: 'DRV-008', reason: ' ' }).ok).toBe(false);
    expect(authorize(db, { vehicleId: 'J-014', substituteDriverId: 'DRV-008' }).ok).toBe(false); // J-014 is on a trip
    expect(authorize(db, { vehicleId: 'J-018', substituteDriverId: 'DRV-018' }).ok).toBe(false); // already its primary
  });

  it('expires on its own at the end time', () => {
    const db = fresh();
    const a = authorize(db, { endsAt: NOW + HOUR });
    expect(a.ok).toBe(true);
    expect(currentAuthorizedDriver(db, 'J-015', NOW + 2 * HOUR).driver?.id).toBe('DRV-015');
  });
});

describe('Done Waiting: the waiting signal and the trip have separate lifecycles', () => {
  it('completes only the signal; the trip stays active until the driver ends it', () => {
    const db = fresh();
    const trip = db.trips.find((t) => t.vehicleId === 'J-014' && t.lifecycle === 'in_transit')!;
    const sent = createWaitingSignal(db, { commuterId: 'U-COM-1', tripId: trip.id, coordinates: pointOn(db, 'san-fernando', 'outbound', 0.8), accuracy: 20, locationSource: 'device' }, NOW, SIM);
    expect(sent.ok).toBe(true);
    if (!sent.ok) return;
    const before = structuredClone(db.trips.find((t) => t.id === trip.id));

    const done = completeWaitingSignal(db, 'U-COM-1', sent.value.id, NOW + 5 * MINUTE);
    expect(done.ok).toBe(true);
    const sig = db.waitingSignals.find((w) => w.id === sent.value.id)!;
    expect(sig.status).toBe('completed');
    expect(sig.closedAt).toBe(NOW + 5 * MINUTE);
    // The trip record is byte-for-byte unchanged.
    expect(db.trips.find((t) => t.id === trip.id)).toEqual(before);
    // The pin leaves the driver's map; the driver is told.
    expect(activeSignalsForTrip(db, trip.id, NOW + 5 * MINUTE).some((w) => w.id === sig.id)).toBe(false);
    expect(db.userNotifications.find((n) => n.userId === 'U-DRV-014' && n.waitingSignalId === sig.id && n.title === 'Commuter finished waiting')).toBeTruthy();
    // Cannot be "done" twice; labels never say Cancelled.
    expect(completeWaitingSignal(db, 'U-COM-1', sig.id, NOW + 6 * MINUTE).ok).toBe(false);
    expect(waitingStatusLabel(sig, NOW + 6 * MINUTE).label).toBe('Completed (Done waiting)');
    expect(tripStatusLabel(db.trips.find((t) => t.id === trip.id)).label).toBe('Active');

    // Later the DRIVER ends the trip: trip Completed; the commuter's completed signal is not rewritten.
    expect(endTrip(db, 'DRV-014', trip.id, NOW + 30 * MINUTE).ok).toBe(true);
    expect(db.trips.find((t) => t.id === trip.id)).toMatchObject({ lifecycle: 'completed', endedAt: NOW + 30 * MINUTE });
    expect(sig.status).toBe('completed');
    const item = commuterHistory(db, 'U-COM-1').find((h) => h.signal.id === sig.id)!;
    expect(item.driver?.fullName).toBe('Joelan Simp Dalangin');
    expect(tripStatusLabel(item.trip).label).toBe('Completed');
  });

  it('only the signal owner can finish it', () => {
    const db = fresh();
    const sampleSignal = db.waitingSignals.find((w) => w.commuterId === 'U-COM-2' && w.status === 'active')!;
    expect(completeWaitingSignal(db, 'U-COM-1', sampleSignal.id, NOW).ok).toBe(false);
    expect(sampleSignal.status).toBe('active');
  });
});

describe('root cause: background sample trips never end a trip someone else controls', () => {
  it('leaves a trip a person started alone, even long after its typical duration', () => {
    const db = fresh();
    const open = db.trips.find((t) => t.vehicleId === 'J-014' && t.lifecycle === 'in_transit')!;
    open.sample = false; // as if DRV-014 had started it from the driver app
    refreshSampleTrips(db, NOW + 3 * HOUR, 'stale');
    expect(open.lifecycle).toBe('in_transit');
  });

  it('does not end a sample trip while a commuter is waiting for it, and later COMPLETES it (never cancels)', () => {
    const db = fresh();
    const open = db.trips.find((t) => t.vehicleId === 'J-014' && t.lifecycle === 'in_transit')!;
    const late = NOW + 60 * MINUTE; // past 45 + 3 min
    const sent = createWaitingSignal(db, { commuterId: 'U-COM-1', tripId: open.id, coordinates: pointOn(db, 'san-fernando', 'outbound', 0.999), accuracy: 20, locationSource: 'device' }, late - 1000, { allowSimulatedLocation: true });
    // (the simulated jeepney is at the end of the route, so the signal may be refused as "passed";
    // force an active signal to model a commuter who sent one earlier)
    if (!sent.ok) db.waitingSignals.push({ ...db.waitingSignals[0], id: 'WS-T', commuterId: 'U-COM-1', tripId: open.id, status: 'active', expiresAt: late + 10 * MINUTE });
    refreshSampleTrips(db, late, 'stale');
    expect(open.lifecycle).toBe('in_transit');
    for (const w of db.waitingSignals) if (w.tripId === open.id && w.status === 'active') w.expiresAt = late; // signals expire
    refreshSampleTrips(db, late + MINUTE, 'stale');
    expect(open.lifecycle).toBe('completed');
    expect(db.trips.some((t) => t.vehicleId === 'J-014' && t.lifecycle === 'cancelled')).toBe(false);
  });
});

describe('record search', () => {
  it('finds linked records by plate, unit, driver, operator and cooperative', () => {
    const db = fresh();
    expect(searchRecords(db, 'demo014').vehicles.map((v) => v.id)).toEqual(['J-014']);
    expect(searchRecords(db, 'j 021').vehicles.map((v) => v.id)).toEqual(['J-021']);
    expect(searchRecords(db, 'dalangin').drivers.map((d) => d.id)).toEqual(['DRV-014']);
    expect(searchRecords(db, 'belmonte').operators.map((o) => o.id)).toEqual(['OPR-001']);
    expect(searchRecords(db, 'pasacao coastal').cooperatives.map((c) => c.id)).toEqual(['coop-pasacao']);
    expect(searchRecords(db, 'x')).toEqual({ drivers: [], vehicles: [], operators: [], cooperatives: [] });
  });
});

describe('schema migration (v5 → v6)', () => {
  it('adds operator links and empty collections without touching accounts or trips', () => {
    const v5 = fresh() as AppDatabase & Record<string, unknown>;
    delete (v5 as Partial<AppDatabase>).operators;
    delete (v5 as Partial<AppDatabase>).driverAuthorizations;
    delete (v5 as Partial<AppDatabase>).vehicleRecords;
    for (const v of v5.vehicles) delete v.operatorId;
    const users = v5.users.length;
    const trips = v5.trips.length;
    const db = migrateDatabase(v5, 5);
    expect(db.schemaVersion).toBe(SCHEMA_VERSION);
    expect(db.driverAuthorizations).toEqual([]);
    expect(db.vehicleRecords).toEqual([]);
    // Fictional sample units (DEMO plates) get the fictional sample operators; nothing else is invented.
    expect(db.vehicles.find((v) => v.id === 'J-014')?.operatorId).toBe('OPR-001');
    expect(db.users).toHaveLength(users);
    expect(db.trips).toHaveLength(trips);
    expect(db.trips.every((t) => t.assignmentType === 'primary')).toBe(true);
  });
});
