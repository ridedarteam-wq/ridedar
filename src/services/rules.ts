/**
 * RideDar business rules.
 *
 * These run on the SERVER (server/app.ts). Every mutating function receives a draft of the database
 * plus the current time and returns a Result; the server persists the draft only when the rule
 * succeeds. The browser imports only the read-only helpers (eligibility preview, validation).
 */
import type {
  AppDatabase,
  AuthorizationStatus,
  Cooperative,
  DocumentStatus,
  DocumentType,
  DriverAuthorization,
  DriverDocument,
  DbView,
  Driver,
  GPSLocation,
  GpsSource,
  LngLat,
  Result,
  RouteDirection,
  RouteVariant,
  ShareFields,
  SystemSettings,
  Trip,
  TripShare,
  User,
  Vehicle,
  VehicleOperator,
  VehicleRecord,
  Violation,
  WaitingSignal,
} from '../types';
import { areaLabelFor, projectOntoLine } from '../lib/geo';
import { newId, newToken } from '../lib/ids';
import { currentLocation, directedPath, gpsFreshness, isAheadOfVehicle, isOpenTrip } from '../lib/trips';

/** Password hashing is injected so the slow KDF (scrypt) only ever runs on the server. */
export interface PasswordHasher {
  hash(password: string): string;
  verify(password: string, hash: string): boolean;
}

const ok = <T,>(value: T): Result<T> => ({ ok: true, value });
const fail = <T,>(error: string, code?: string): Result<T> => ({ ok: false, error, code });

function pushAdmin(db: AppDatabase, n: Omit<AppDatabase['adminNotifications'][number], 'id' | 'read'>) {
  db.adminNotifications.unshift({ id: newId('AN'), read: false, ...n });
}

function pushUser(db: AppDatabase, n: Omit<AppDatabase['userNotifications'][number], 'id' | 'read'>) {
  db.userNotifications.unshift({ id: newId('UN'), read: false, ...n });
}

/* ------------------------------------------------------------------ */
/* Authentication                                                       */
/* ------------------------------------------------------------------ */

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const PH_MOBILE_RE = /^(09|\+639)\d{9}$/;

export interface RegisterInput {
  fullName: string;
  email: string;
  phone: string;
  password: string;
}

export function validateRegistration(db: Pick<DbView, 'users'>, input: RegisterInput): Record<string, string> {
  const errors: Record<string, string> = {};
  if (input.fullName.trim().length < 2) errors.fullName = 'Enter your full name.';
  if (!EMAIL_RE.test(input.email.trim())) errors.email = 'Enter a valid email address.';
  else if (db.users.some((u) => u.login.toLowerCase() === input.email.trim().toLowerCase())) errors.email = 'An account with this email already exists.';
  const phone = input.phone.replace(/[\s-]/g, '');
  if (phone && !PH_MOBILE_RE.test(phone)) errors.phone = 'Use a PH mobile number, e.g. 09171234567.';
  const pwError = passwordProblem(input.password);
  if (pwError) errors.password = pwError;
  return errors;
}

/** Shared password policy for every role. Returns a message, or '' when acceptable. */
export function passwordProblem(password: string): string {
  if (password.length < 8) return 'Use at least 8 characters.';
  if (password.length > 128) return 'Use at most 128 characters.';
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return 'Include at least one letter and one number.';
  return '';
}

/**
 * Live comparison of "password" and "confirm password", kept SEPARATE from the strength policy.
 * - 'empty': nothing typed in the confirmation yet → neutral, no premature message.
 * - 'match' / 'mismatch': compared on every keystroke of EITHER field.
 */
export type PasswordMatch = 'empty' | 'match' | 'mismatch';
export function passwordMatchState(password: string, confirm: string): PasswordMatch {
  if (!confirm) return 'empty';
  return password === confirm ? 'match' : 'mismatch';
}
export const PASSWORD_MATCH_TEXT = { match: 'Passwords match.', mismatch: 'Passwords do not match.' } as const;

export function registerCommuter(db: AppDatabase, input: RegisterInput, now: number, pw: PasswordHasher): Result<User> {
  const errors = validateRegistration(db, input);
  const first = Object.values(errors)[0];
  if (first) return fail(first, 'validation');
  const user: User = {
    id: newId('U-COM'),
    role: 'commuter',
    login: input.email.trim().toLowerCase(),
    fullName: input.fullName.trim(),
    phone: input.phone.replace(/[\s-]/g, '') || undefined,
    passwordHash: pw.hash(input.password),
    createdAt: now,
    accountStatus: 'active',
  };
  db.users.push(user);
  pushUser(db, { userId: user.id, kind: 'system', title: 'Welcome to RideDar', body: 'Choose a route and travel direction to see active jeepneys.', tripId: null, waitingSignalId: null, createdAt: now });
  return ok(user);
}

/** A fixed hash used when the login does not exist, so response time does not reveal valid logins. */
let dummyHash: string | null = null;

export function authenticate(db: AppDatabase, role: User['role'], login: string, password: string, pw: PasswordHasher, now?: number): Result<User> {
  const norm = login.trim().toLowerCase();
  const user = db.users.find((u) => u.role === role && u.login.toLowerCase() === norm);
  if (!user) {
    dummyHash ??= pw.hash('ridedar-timing-equaliser-0');
    pw.verify(password, dummyHash);
  }
  if (!user || !pw.verify(password, user.passwordHash)) {
    return fail(role === 'driver' ? 'Invalid Driver ID or password.' : 'Incorrect login or password.', 'auth');
  }
  if (user.accountStatus !== 'active') return fail('This account is deactivated. Contact the LCC Terminal Administrator.', 'deactivated');
  if (now) user.lastLoginAt = now;
  return ok(user);
}

/** Any signed-in user changes their own password (required after an admin-issued temporary one). */
export function changePassword(db: AppDatabase, userId: string, currentPassword: string, newPassword: string, pw: PasswordHasher): Result<User> {
  const user = db.users.find((u) => u.id === userId);
  if (!user) return fail('Account not found.', 'not_found');
  if (!pw.verify(currentPassword, user.passwordHash)) return fail('Your current password is incorrect.', 'auth');
  const problem = passwordProblem(newPassword);
  if (problem) return fail(problem, 'validation');
  if (newPassword === currentPassword) return fail('Choose a password different from the current one.', 'validation');
  user.passwordHash = pw.hash(newPassword);
  user.mustChangePassword = false;
  return ok(user);
}

export function updateCommuterProfile(db: AppDatabase, userId: string, patch: { fullName: string; phone: string }): Result<User> {
  const user = db.users.find((u) => u.id === userId && u.role === 'commuter');
  if (!user) return fail('Account not found.');
  if (patch.fullName.trim().length < 2) return fail('Enter your full name.');
  const phone = patch.phone.replace(/[\s-]/g, '');
  if (phone && !PH_MOBILE_RE.test(phone)) return fail('Use a PH mobile number, e.g. 09171234567.');
  user.fullName = patch.fullName.trim();
  user.phone = phone || undefined;
  return ok(user);
}

/* ------------------------------------------------------------------ */
/* Driver trips                                                         */
/* ------------------------------------------------------------------ */

export function driverOpenTrip(db: Pick<DbView, 'trips'>, driverId: string): Trip | undefined {
  return db.trips.find((t) => t.driverId === driverId && isOpenTrip(t));
}

/* ------------------------------------------------------------------ */
/* Primary and substitute driver assignments                            */
/* ------------------------------------------------------------------ */

export function authorizationStatus(a: DriverAuthorization, now: number): AuthorizationStatus {
  if (a.revokedAt !== null) return 'revoked';
  if (now < a.startsAt) return 'scheduled';
  if (now >= a.endsAt) return 'ended';
  return 'active';
}

type AuthView = Pick<DbView, 'driverAuthorizations'>;

/** The substitute authorisation in force for a jeepney right now, if any. */
export function activeAuthorizationForVehicle(db: AuthView, vehicleId: string, now: number): DriverAuthorization | undefined {
  return (db.driverAuthorizations ?? []).find((a) => a.vehicleId === vehicleId && authorizationStatus(a, now) === 'active');
}

/** The authorisation that currently lets this driver operate someone else's jeepney, if any. */
export function activeAuthorizationForDriver(db: AuthView, driverId: string, now: number): DriverAuthorization | undefined {
  return (db.driverAuthorizations ?? []).find((a) => a.substituteDriverId === driverId && authorizationStatus(a, now) === 'active');
}

export interface EffectiveAssignment {
  /** The jeepney this driver may operate right now (null = none). */
  vehicleId: string | null;
  kind: 'primary' | 'substitute' | 'none';
  authorization: DriverAuthorization | null;
  /** Set when the driver's OWN jeepney is currently authorised to a substitute. */
  delegatedTo: DriverAuthorization | null;
}

/**
 * Which jeepney a driver is authorised to operate now. A substitute authorisation takes priority;
 * a primary driver whose jeepney is authorised to a substitute may not operate it meanwhile.
 */
export function effectiveAssignment(db: Pick<DbView, 'drivers' | 'driverAuthorizations'>, driverId: string, now: number): EffectiveAssignment {
  const sub = activeAuthorizationForDriver(db, driverId, now);
  if (sub) return { vehicleId: sub.vehicleId, kind: 'substitute', authorization: sub, delegatedTo: null };
  const driver = db.drivers.find((d) => d.id === driverId);
  if (!driver?.vehicleId) return { vehicleId: null, kind: 'none', authorization: null, delegatedTo: null };
  const delegated = activeAuthorizationForVehicle(db, driver.vehicleId, now);
  if (delegated && delegated.substituteDriverId !== driverId) return { vehicleId: null, kind: 'primary', authorization: null, delegatedTo: delegated };
  return { vehicleId: driver.vehicleId, kind: 'primary', authorization: null, delegatedTo: null };
}

/** The driver currently authorised to operate a jeepney: an active substitute, else its primary driver. */
export function currentAuthorizedDriver(
  db: Pick<DbView, 'drivers' | 'driverAuthorizations'>,
  vehicleId: string,
  now: number,
): { driver: Driver | undefined; kind: 'primary' | 'substitute'; authorization: DriverAuthorization | null } {
  const auth = activeAuthorizationForVehicle(db, vehicleId, now);
  if (auth) return { driver: db.drivers.find((d) => d.id === auth.substituteDriverId), kind: 'substitute', authorization: auth };
  return { driver: db.drivers.find((d) => d.vehicleId === vehicleId), kind: 'primary', authorization: null };
}

interface DriverContext {
  driver: Driver;
  user: User;
  vehicle: Vehicle;
  assignment: EffectiveAssignment;
}

const fmtDateTime = (t: number) => new Date(t).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' });

function driverContext(db: AppDatabase, driverId: string, now: number): Result<DriverContext> {
  const driver = db.drivers.find((d) => d.id === driverId);
  if (!driver) return fail('Driver record not found.', 'not_found');
  const user = db.users.find((u) => u.id === driver.userId);
  if (!user || user.accountStatus !== 'active') return fail('Driver account is not active.', 'deactivated');
  const assignment = effectiveAssignment(db, driverId, now);
  if (assignment.delegatedTo) {
    const sub = db.drivers.find((d) => d.id === assignment.delegatedTo!.substituteDriverId);
    return fail(
      `${driver.vehicleId} is currently authorised to substitute driver ${sub?.fullName ?? assignment.delegatedTo.substituteDriverId} until ${fmtDateTime(assignment.delegatedTo.endsAt)}. Contact the LCC Terminal Administrator.`,
      'substituted',
    );
  }
  if (!assignment.vehicleId) return fail('No jeepney or route is assigned to you. Contact the LCC Terminal Administrator.', 'unassigned');
  const vehicle = db.vehicles.find((v) => v.id === assignment.vehicleId);
  if (!vehicle) return fail('Assigned jeepney record not found.', 'unassigned');
  if (vehicle.status !== 'active') return fail(`Jeepney ${vehicle.id} is marked "${vehicle.status}" and cannot start a trip.`, 'vehicle_inactive');
  if (assignment.kind === 'primary' && vehicle.routeId !== driver.routeId) return fail('Your jeepney and route assignments do not match. Contact the administrator.', 'mismatch');
  return ok({ driver, user, vehicle, assignment });
}

/** Trip Activation: driver confirms direction; trip becomes "available" at its origin. */
export function activateTrip(db: AppDatabase, driverId: string, direction: RouteDirection, now: number): Result<Trip> {
  const ctx = driverContext(db, driverId, now);
  if (!ctx.ok) return ctx;
  const { driver, vehicle, assignment } = ctx.value;
  if (direction !== 'outbound' && direction !== 'inbound') return fail('Select a travel direction.', 'direction');
  if (driverOpenTrip(db, driver.id)) return fail('You already have an active trip. End it before starting another.', 'conflict');
  const vehicleTrip = db.trips.find((t) => t.vehicleId === vehicle.id && isOpenTrip(t));
  if (vehicleTrip) return fail(`Jeepney ${vehicle.id} already has an active trip (${vehicleTrip.id}).`, 'conflict');

  const trip: Trip = {
    id: newId('TRP'),
    vehicleId: vehicle.id,
    driverId: driver.id,
    routeId: vehicle.routeId,
    variantId: vehicle.variantId,
    direction,
    lifecycle: 'available',
    activatedAt: now,
    startedAt: null,
    endedAt: null,
    gpsMode: null,
    lastLocation: null,
    // The ACTUAL driver of this trip, fixed now so later reassignments never rewrite history.
    assignmentType: assignment.kind === 'substitute' ? 'substitute' : 'primary',
    authorizationId: assignment.authorization?.id ?? null,
  };
  db.trips.push(trip);
  driver.dutyStatus = 'on_duty';
  return ok(trip);
}

export function cancelActivation(db: AppDatabase, driverId: string, tripId: string, now: number): Result<Trip> {
  const trip = db.trips.find((t) => t.id === tripId && t.driverId === driverId);
  if (!trip || trip.lifecycle !== 'available') return fail('Only a trip that has not departed can be cancelled.');
  trip.lifecycle = 'cancelled';
  trip.endedAt = now;
  trip.gpsMode = null;
  closeSignalsForTrip(db, trip, now, 'Trip activation was cancelled by the driver');
  return ok(trip);
}

/** Start Trip: records the actual start time, sets In Transit and begins permitted GPS updates. */
export function startTrip(db: AppDatabase, driverId: string, tripId: string, gpsMode: GpsSource, now: number): Result<Trip> {
  const ctx = driverContext(db, driverId, now);
  if (!ctx.ok) return ctx;
  const trip = db.trips.find((t) => t.id === tripId);
  if (!trip || trip.driverId !== driverId) return fail('Trip not found for this driver.', 'not_found');
  if (trip.lifecycle !== 'available') return fail('This trip has already started or is closed.', 'state');
  if (trip.vehicleId !== ctx.value.vehicle.id) return fail(`You are no longer authorised to operate ${trip.vehicleId}. Cancel this activation and contact the administrator.`, 'forbidden');
  const other = db.trips.find((t) => t.id !== trip.id && t.vehicleId === trip.vehicleId && t.lifecycle === 'in_transit');
  if (other) return fail(`Jeepney ${trip.vehicleId} already has a trip in transit.`, 'conflict');

  trip.lifecycle = 'in_transit';
  trip.startedAt = now;
  trip.gpsMode = gpsMode;
  const route = db.routes.find((r) => r.id === trip.routeId);
  pushAdmin(db, {
    type: 'departure',
    title: `${trip.vehicleId} departed ${trip.direction === 'outbound' ? 'LCC Terminal' : route?.municipality ?? ''}`,
    message: `${trip.direction === 'outbound' ? 'Outbound' : 'Inbound'} · ${route?.name ?? trip.routeId} · Driver ${ctx.value.driver.fullName}.`,
    tripId: trip.id,
    createdAt: now,
  });
  return ok(trip);
}

/** Rough validity check for a reported coordinate pair ([lng, lat]). */
export function isValidLngLat(c: unknown): c is LngLat {
  return Array.isArray(c) && c.length === 2 && c.every((n) => typeof n === 'number' && Number.isFinite(n)) && Math.abs(c[0] as number) <= 180 && Math.abs(c[1] as number) <= 90;
}

export function recordTripLocation(db: AppDatabase, driverId: string, tripId: string, loc: GPSLocation): Result<Trip> {
  const trip = db.trips.find((t) => t.id === tripId && t.driverId === driverId);
  if (!trip || !isOpenTrip(trip)) return fail('Trip is not active.', 'state');
  if (trip.gpsMode !== 'device') return fail('This trip is not set to use device GPS.', 'state');
  if (!isValidLngLat(loc.coordinates) || !(loc.accuracy > 0)) return fail('Invalid location fix.', 'validation');
  trip.lastLocation = loc;
  return ok(trip);
}

export function setTripGpsMode(db: AppDatabase, driverId: string, tripId: string, mode: GpsSource | null, now: number): Result<Trip> {
  const trip = db.trips.find((t) => t.id === tripId && t.driverId === driverId);
  if (!trip || !isOpenTrip(trip)) return fail('Trip is not active.');
  // Freeze the last simulated point so switching to device/none never fabricates a fresh fix.
  if (trip.gpsMode === 'simulated') {
    const route = db.routes.find((r) => r.id === trip.routeId);
    if (route) trip.lastLocation = currentLocation(trip, route, now);
  }
  trip.gpsMode = mode;
  return ok(trip);
}

function closeSignalsForTrip(db: AppDatabase, trip: Trip, now: number, reason: string): number {
  let closed = 0;
  for (const s of db.waitingSignals) {
    if (s.tripId === trip.id && s.status === 'active') {
      s.status = 'closed';
      s.closedAt = now;
      s.closedReason = reason;
      closed++;
      pushUser(db, {
        userId: s.commuterId,
        kind: 'trip_update',
        title: `Waiting signal ended — ${trip.vehicleId}`,
        body: `${reason}. Your waiting signal is no longer visible to the driver.`,
        tripId: trip.id,
        waitingSignalId: s.id,
        createdAt: now,
      });
    }
  }
  return closed;
}

/** End Trip: completes the trip, stops GPS sharing, closes linked waiting signals, records arrival. */
export function endTrip(db: AppDatabase, driverId: string, tripId: string, now: number): Result<{ trip: Trip; closedSignals: number }> {
  const trip = db.trips.find((t) => t.id === tripId);
  if (!trip || trip.driverId !== driverId) return fail('Trip not found for this driver.', 'not_found');
  if (trip.lifecycle !== 'in_transit') return fail('Only a trip in transit can be ended.', 'state');
  const route = db.routes.find((r) => r.id === trip.routeId);
  if (route) {
    const loc = currentLocation(trip, route, now);
    if (loc) trip.lastLocation = loc;
  }
  trip.lifecycle = 'completed';
  trip.endedAt = now;
  trip.gpsMode = null;
  const closedSignals = closeSignalsForTrip(db, trip, now, 'The trip was completed');
  for (const share of db.shares) {
    if (share.tripId === trip.id && share.status === 'active') share.status = 'expired';
  }
  if (trip.direction === 'inbound') {
    pushAdmin(db, {
      type: 'arrival',
      title: `${trip.vehicleId} arrived at LCC Terminal`,
      message: `Inbound from ${route?.municipality ?? trip.routeId}. Actual arrival recorded by the driver. Return trip: not confirmed.`,
      tripId: trip.id,
      createdAt: now,
    });
  } else {
    pushAdmin(db, {
      type: 'status_change',
      title: `${trip.vehicleId} completed outbound trip`,
      message: `Arrived at ${route?.municipality ?? trip.routeId}. Trip saved to history.`,
      tripId: trip.id,
      createdAt: now,
    });
  }
  return ok({ trip, closedSignals });
}

export function setDutyStatus(db: AppDatabase, driverId: string, status: Driver['dutyStatus']): Result<Driver> {
  const driver = db.drivers.find((d) => d.id === driverId);
  if (!driver) return fail('Driver not found.');
  if (status === 'off_duty' && driverOpenTrip(db, driverId)) return fail('End or cancel your active trip before going off duty.');
  driver.dutyStatus = status;
  return ok(driver);
}

/* ------------------------------------------------------------------ */
/* "I'm Waiting" signals                                                */
/* ------------------------------------------------------------------ */

/** Driver notification wording (shown on the driver's phone only). */
export const WAITING_TITLE = 'Commuter Waiting Nearby';
export const waitingBody = (areaLabel: string) => `A commuter has sent a waiting signal along your route. Area: ${areaLabel}.`;

export interface WaitingEligibility {
  eligible: boolean;
  reasons: string[];
  areaLabel: string;
  distanceFromRouteKm: number;
}

/** Location accuracy + basic route eligibility check, shown on the Confirm Location screen. */
export function checkWaitingEligibility(db: DbView, tripId: string, coords: LngLat, accuracy: number, now: number): WaitingEligibility {
  const reasons: string[] = [];
  const trip = db.trips.find((t) => t.id === tripId);
  const route = trip && db.routes.find((r) => r.id === trip.routeId);
  if (!trip || !route) return { eligible: false, reasons: ['Trip not found.'], areaLabel: '—', distanceFromRouteKm: Infinity };
  const s = db.settings;
  if (!isOpenTrip(trip)) reasons.push('This jeepney is no longer on an active trip.');
  if (!(accuracy > 0) || accuracy > s.maxLocationAccuracyM) {
    reasons.push(`Location accuracy is too low (±${Math.round(accuracy)} m). Move to an open area and try again (needs ±${s.maxLocationAccuracyM} m or better).`);
  }
  const proj = projectOntoLine(coords, directedPath(route, trip.direction));
  if (proj.offsetKm > s.maxDistanceFromRouteKm) {
    reasons.push(`You appear to be ${proj.offsetKm.toFixed(1)} km from the ${route.name} route. Waiting signals must be sent from along the route (within ${s.maxDistanceFromRouteKm} km).`);
  } else if (trip.lifecycle === 'in_transit') {
    const vehicleLoc = currentLocation(trip, route, now);
    if (vehicleLoc && gpsFreshness(vehicleLoc, now, s) === 'live' && !isAheadOfVehicle(trip, route, vehicleLoc.coordinates, coords)) {
      reasons.push(`${trip.vehicleId} appears to have already passed your location.`);
    }
  }
  return { eligible: reasons.length === 0, reasons, areaLabel: areaLabelFor(coords, route.stops), distanceFromRouteKm: proj.offsetKm };
}

export interface WaitingInput {
  commuterId: string;
  tripId: string;
  coordinates: LngLat;
  accuracy: number;
  locationSource: GpsSource;
}

/** A commuter's one active waiting signal (RideDar allows only one at a time), if any. */
export function activeSignalForCommuter(db: Pick<DbView, 'waitingSignals'>, commuterId: string, now: number): WaitingSignal | undefined {
  return db.waitingSignals.filter((w) => w.commuterId === commuterId && w.status === 'active' && w.expiresAt > now).sort((a, b) => b.createdAt - a.createdAt)[0];
}

export function createWaitingSignal(
  db: AppDatabase,
  input: WaitingInput,
  now: number,
  opts: { allowSimulatedLocation: boolean; replaceSignalId?: string | null },
): Result<WaitingSignal> {
  const commuter = db.users.find((u) => u.id === input.commuterId && u.role === 'commuter' && u.accountStatus === 'active');
  if (!commuter) return fail('Log in as a commuter to send a waiting signal.', 'auth');
  if (!isValidLngLat(input.coordinates) || !(input.accuracy > 0)) return fail('Your location could not be read. Try again.', 'validation');
  if (input.locationSource === 'simulated' && !opts.allowSimulatedLocation) return fail('Simulated locations are not accepted. Allow location access to continue.', 'simulated_disabled');
  const trip = db.trips.find((t) => t.id === input.tripId);
  if (!trip) return fail('Trip not found.', 'not_found');
  if (!isOpenTrip(trip)) return fail('This trip is not active. Waiting signals can only be sent to active trips.', 'inactive');

  const duplicate = db.waitingSignals.find((w) => w.commuterId === commuter.id && w.tripId === trip.id && w.status === 'active' && w.expiresAt > now);
  if (duplicate) return fail(`You already have an active waiting signal for ${trip.vehicleId}.`, 'duplicate');

  // Only ONE active waiting request per commuter. Replacing one is an explicit, confirmed choice:
  // the old signal is cancelled in the same transaction (if the new one fails, nothing changes).
  const elsewhere = activeSignalForCommuter(db, commuter.id, now);
  if (elsewhere) {
    if (opts.replaceSignalId !== elsewhere.id) {
      return fail(`You are already waiting for ${elsewhere.vehicleId}. Cancel that waiting signal first, or choose to replace it.`, 'active_elsewhere');
    }
    elsewhere.status = 'cancelled';
    elsewhere.closedAt = now;
    elsewhere.closedReason = `Replaced by a waiting signal for ${trip.vehicleId}`;
  }

  const last = db.waitingSignals.filter((w) => w.commuterId === commuter.id).sort((a, b) => b.createdAt - a.createdAt)[0];
  const waitMs = db.settings.waitingRateLimitSec * 1000 - (now - (last?.createdAt ?? 0));
  if (last && waitMs > 0) return fail(`Please wait ${Math.ceil(waitMs / 1000)} seconds before sending another waiting signal.`, 'rate_limited');

  const elig = checkWaitingEligibility(db, trip.id, input.coordinates, input.accuracy, now);
  if (!elig.eligible) return fail(elig.reasons[0], 'ineligible');

  const signal: WaitingSignal = {
    id: newId('WS'),
    commuterId: commuter.id,
    tripId: trip.id,
    driverId: trip.driverId,
    vehicleId: trip.vehicleId,
    routeId: trip.routeId,
    direction: trip.direction,
    coordinates: input.coordinates,
    accuracy: Math.round(input.accuracy),
    locationSource: input.locationSource === 'simulated' ? 'simulated' : 'device',
    areaLabel: elig.areaLabel,
    createdAt: now,
    expiresAt: now + db.settings.waitingSignalTtlMin * 60_000,
    status: 'active',
    closedAt: null,
    closedReason: null,
  };
  db.waitingSignals.push(signal);

  // Notify ONLY the driver assigned to this trip.
  const driver = db.drivers.find((d) => d.id === trip.driverId);
  if (driver) {
    pushUser(db, {
      userId: driver.userId,
      kind: 'waiting_signal',
      title: WAITING_TITLE,
      body: waitingBody(signal.areaLabel),
      tripId: trip.id,
      waitingSignalId: signal.id,
      createdAt: now,
    });
  }
  return ok(signal);
}

/**
 * "Done Waiting": the commuter ends THEIR waiting signal. This is the normal end of a signal and is
 * recorded as `completed` (not cancelled). It changes the signal only: the trip, its status, its
 * driver and its history are never touched here — the driver alone ends the trip (endTrip).
 * The driver is told that this commuter is no longer waiting; the map pin disappears because the
 * driver's map shows active signals only.
 */
export function completeWaitingSignal(db: AppDatabase, commuterId: string, signalId: string, now: number): Result<WaitingSignal> {
  const s = db.waitingSignals.find((w) => w.id === signalId && w.commuterId === commuterId);
  if (!s) return fail('Waiting signal not found.', 'not_found');
  if (s.status !== 'active' || s.expiresAt <= now) return fail('This waiting signal has already ended.', 'state');
  s.status = 'completed';
  s.closedAt = now;
  s.closedReason = 'Done waiting';
  const driver = db.drivers.find((d) => d.id === s.driverId);
  if (driver) {
    pushUser(db, {
      userId: driver.userId,
      kind: 'trip_update',
      title: 'Commuter finished waiting',
      body: `A commuter (${s.areaLabel}) is no longer waiting. Their pin was removed from your map. Your trip continues.`,
      tripId: s.tripId,
      waitingSignalId: s.id,
      createdAt: now,
    });
  }
  return ok(s);
}

export function activeSignalsForTrip(db: Pick<DbView, 'waitingSignals'>, tripId: string, now: number): WaitingSignal[] {
  return db.waitingSignals.filter((w) => w.tripId === tripId && w.status === 'active' && w.expiresAt > now);
}

/* ------------------------------------------------------------------ */
/* Housekeeping (expiry, GPS warnings)                                  */
/* ------------------------------------------------------------------ */

export function runHousekeeping(db: AppDatabase, now: number): number {
  let changes = 0;
  for (const s of db.waitingSignals) {
    if (s.status === 'active' && s.expiresAt <= now) {
      s.status = 'expired';
      s.closedAt = now;
      s.closedReason = 'Expired';
      changes++;
    }
  }
  for (const sh of db.shares) {
    if (sh.status === 'active' && sh.expiresAt <= now) {
      sh.status = 'expired';
      changes++;
    }
  }
  for (const trip of db.trips) {
    if (trip.lifecycle !== 'in_transit') continue;
    const route = db.routes.find((r) => r.id === trip.routeId);
    if (!route) continue;
    const fresh = gpsFreshness(currentLocation(trip, route, now), now, db.settings);
    if (fresh === 'unavailable' || fresh === 'none') {
      const already = db.adminNotifications.some((n) => n.type === 'gps_warning' && n.tripId === trip.id);
      if (!already) {
        pushAdmin(db, {
          type: 'gps_warning',
          title: `${trip.vehicleId} GPS signal lost`,
          message: `No location update for more than ${Math.round(db.settings.gpsUnavailableAfterSec / 60)} minutes on trip ${trip.id}.`,
          tripId: trip.id,
          createdAt: now,
        });
        changes++;
      }
    }
  }
  return changes;
}

/* ------------------------------------------------------------------ */
/* Trip Companion / Trusted Contact sharing                             */
/* ------------------------------------------------------------------ */

export interface ShareInput {
  commuterId: string;
  tripId: string;
  contactLabel: string;
  fields: ShareFields;
  commuterLocation: GPSLocation | null;
  durationMin: number;
}

export function createShare(db: AppDatabase, input: ShareInput, now: number): Result<TripShare> {
  const trip = db.trips.find((t) => t.id === input.tripId);
  if (!trip || !isOpenTrip(trip)) return fail('You can only share an active trip.');
  if (input.commuterLocation && !isValidLngLat(input.commuterLocation.coordinates)) return fail('Invalid location.', 'validation');
  const active = db.shares.filter((s) => s.commuterId === input.commuterId && s.status === 'active' && s.expiresAt > now);
  if (active.length >= 5) return fail('You already have 5 active sharing links. Stop one before creating another.', 'limit');
  if (!Object.values(input.fields).some(Boolean)) return fail('Select at least one detail to share.');
  if (input.fields.myLocation && !input.commuterLocation) return fail('Allow location access to share your location, or turn that detail off.');
  const maxMin = db.settings.shareLinkTtlMin;
  const duration = Math.min(Math.max(5, input.durationMin), maxMin);
  const share: TripShare = {
    id: newId('SHR'),
    token: newToken(),
    commuterId: input.commuterId,
    tripId: trip.id,
    contactLabel: input.contactLabel.trim().slice(0, 40) || 'Trusted contact',
    fields: { ...input.fields },
    commuterLocation: input.fields.myLocation ? input.commuterLocation : null,
    createdAt: now,
    expiresAt: now + duration * 60_000,
    status: 'active',
  };
  db.shares.push(share);
  return ok(share);
}

export function updateShareLocation(db: AppDatabase, commuterId: string, shareId: string, loc: GPSLocation): Result<TripShare> {
  const share = db.shares.find((s) => s.id === shareId && s.commuterId === commuterId);
  if (!share || share.status !== 'active') return fail('Sharing session is not active.');
  if (!share.fields.myLocation) return fail('Location is not part of this share.');
  if (!isValidLngLat(loc.coordinates)) return fail('Invalid location.', 'validation');
  share.commuterLocation = loc;
  return ok(share);
}

export function stopShare(db: AppDatabase, commuterId: string, shareId: string): Result<TripShare> {
  const share = db.shares.find((s) => s.id === shareId && s.commuterId === commuterId);
  if (!share) return fail('Sharing session not found.');
  share.status = 'stopped';
  return ok(share);
}

/** Resolves a share token for the read-only Trusted Contact page. */
export function resolveShare(db: Pick<DbView, 'shares'>, token: string, now: number): Result<TripShare> {
  const share = db.shares.find((s) => s.token === token);
  if (!share) return fail('This link is invalid.', 'invalid');
  if (share.status === 'stopped') return fail('The commuter has stopped sharing.', 'stopped');
  if (share.status === 'expired' || share.expiresAt <= now) return fail('This sharing link has expired.', 'expired');
  return ok(share);
}

export function logShareAccess(db: AppDatabase, shareId: string, now: number) {
  const recent = db.shareAccessLog.find((a) => a.shareId === shareId && now - a.accessedAt < 5 * 60_000);
  if (!recent) db.shareAccessLog.push({ id: newId('ACC'), shareId, accessedAt: now });
}

/* ------------------------------------------------------------------ */
/* Administration                                                       */
/* ------------------------------------------------------------------ */

export interface DriverAccountInput {
  id: string;
  fullName: string;
  licenseNumber: string;
  contactNumber: string;
  cooperativeId: string;
  vehicleId: string | null;
  temporaryPassword: string;
  email?: string;
  licenseExpiry?: string;
  restrictionCodes?: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isValidDate = (d: string) => DATE_RE.test(d) && !Number.isNaN(new Date(`${d}T00:00:00Z`).getTime()) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
const CONTACT_RE = /^[+\d()\s-]{7,20}$/;

/** Validates the private driver details shared by "create" and "edit". Returns a message or ''. */
function driverDetailsProblem(d: { fullName: string; licenseNumber?: string; contactNumber?: string; email?: string; licenseExpiry?: string; restrictionCodes?: string }): string {
  if (d.fullName.trim().length < 2) return 'Enter the driver’s full name.';
  if (d.fullName.trim().length > 100) return 'Full name is too long.';
  if ((d.licenseNumber ?? '').trim().length > 30) return 'License number is too long.';
  if (d.contactNumber?.trim() && !CONTACT_RE.test(d.contactNumber.trim())) return 'Enter a valid contact number, e.g. 09171234567.';
  if (d.email?.trim() && !EMAIL_RE.test(d.email.trim())) return 'Enter a valid e-mail address.';
  if (d.licenseExpiry?.trim() && !isValidDate(d.licenseExpiry.trim())) return 'Enter the license expiration date.';
  if ((d.restrictionCodes ?? '').trim().length > 40) return 'Restriction codes are too long.';
  return '';
}

/** Closes the driver's current jeepney assignment (if any) and opens a new one, keeping history. */
function setAssignment(db: AppDatabase, driver: Driver, vehicleId: string | null, now: number) {
  if (driver.vehicleId === vehicleId) return;
  for (const a of db.vehicleAssignments) if (a.driverId === driver.id && a.endedAt === null) a.endedAt = now;
  if (vehicleId) db.vehicleAssignments.push({ id: newId('ASG'), driverId: driver.id, vehicleId, startedAt: now, endedAt: null });
  const vehicle = vehicleId ? db.vehicles.find((v) => v.id === vehicleId) : null;
  driver.vehicleId = vehicle?.id ?? null;
  driver.routeId = vehicle?.routeId ?? null;
  if (vehicle) driver.cooperativeId = vehicle.cooperativeId;
}

export function createDriverAccount(db: AppDatabase, input: DriverAccountInput, now: number, pw: PasswordHasher): Result<Driver> {
  const id = input.id.trim().toUpperCase();
  if (!/^DRV-\d{3,}$/.test(id)) return fail('Driver ID must look like DRV-025.');
  if (db.drivers.some((d) => d.id === id) || db.users.some((u) => u.login.toUpperCase() === id)) return fail(`Driver ID ${id} already exists.`);
  const problem = driverDetailsProblem(input);
  if (problem) return fail(problem, 'validation');
  if (!db.cooperatives.some((c) => c.id === input.cooperativeId)) return fail('Select a cooperative.', 'validation');
  const pwIssue = passwordProblem(input.temporaryPassword);
  if (pwIssue) return fail(`Temporary password: ${pwIssue}`);
  const vehicle = input.vehicleId ? db.vehicles.find((v) => v.id === input.vehicleId) : null;
  if (input.vehicleId && !vehicle) return fail('Selected jeepney not found.');
  if (vehicle && db.drivers.some((d) => d.vehicleId === vehicle.id)) return fail(`Jeepney ${vehicle.id} is already assigned to another driver.`);
  const userId = `U-${id}`;
  db.users.push({ id: userId, role: 'driver', login: id, fullName: input.fullName.trim(), passwordHash: pw.hash(input.temporaryPassword), createdAt: now, accountStatus: 'active', mustChangePassword: true });
  const driver: Driver = {
    id,
    userId,
    fullName: input.fullName.trim(),
    licenseNumber: input.licenseNumber.trim(),
    contactNumber: input.contactNumber.trim(),
    email: input.email?.trim() || null,
    licenseExpiry: input.licenseExpiry?.trim() || null,
    restrictionCodes: input.restrictionCodes?.trim() ?? '',
    cooperativeId: input.cooperativeId,
    vehicleId: null,
    routeId: null,
    dutyStatus: 'off_duty',
    createdAt: now,
  };
  db.drivers.push(driver);
  setAssignment(db, driver, vehicle?.id ?? null, now);
  pushAdmin(db, { type: 'account', title: `Driver account ${id} created`, message: `${driver.fullName}${vehicle ? ` assigned to ${vehicle.id}` : ' (no jeepney assigned yet)'}.`, tripId: null, createdAt: now });
  return ok(driver);
}

export interface DriverPatch {
  fullName: string;
  licenseNumber: string;
  contactNumber: string;
  email?: string;
  licenseExpiry?: string;
  restrictionCodes?: string;
  /** `undefined` = leave the assignment unchanged. */
  vehicleId?: string | null;
  newPassword?: string;
}

/** Edits driver details, the jeepney assignment and/or issues a new temporary password. */
export function updateDriver(db: AppDatabase, driverId: string, patch: DriverPatch, pw: PasswordHasher, now = Date.now()): Result<Driver> {
  const driver = db.drivers.find((d) => d.id === driverId);
  if (!driver) return fail('Driver not found.', 'not_found');
  const problem = driverDetailsProblem(patch);
  if (problem) return fail(problem, 'validation');
  const nextVehicle = patch.vehicleId === undefined ? driver.vehicleId : patch.vehicleId;
  if (nextVehicle !== driver.vehicleId) {
    if (driverOpenTrip(db, driverId)) return fail('Cannot change the jeepney assignment while the driver has an active trip.', 'conflict');
    if (nextVehicle && !db.vehicles.some((v) => v.id === nextVehicle)) return fail('Selected jeepney not found.');
    if (nextVehicle && db.drivers.some((d) => d.id !== driverId && d.vehicleId === nextVehicle)) return fail(`Jeepney ${nextVehicle} is already assigned to another driver.`, 'conflict');
  }
  if (patch.newPassword) {
    const pwIssue = passwordProblem(patch.newPassword);
    if (pwIssue) return fail(`Temporary password: ${pwIssue}`);
  }
  driver.fullName = patch.fullName.trim();
  driver.licenseNumber = patch.licenseNumber.trim();
  driver.contactNumber = patch.contactNumber.trim();
  if (patch.email !== undefined) driver.email = patch.email.trim() || null;
  if (patch.licenseExpiry !== undefined) driver.licenseExpiry = patch.licenseExpiry.trim() || null;
  if (patch.restrictionCodes !== undefined) driver.restrictionCodes = patch.restrictionCodes.trim();
  setAssignment(db, driver, nextVehicle, now);
  const user = db.users.find((u) => u.id === driver.userId);
  if (user) {
    user.fullName = driver.fullName;
    if (patch.newPassword) {
      user.passwordHash = pw.hash(patch.newPassword);
      user.mustChangePassword = true;
    }
  }
  return ok(driver);
}

/* ------------------------------------------------------------------ */
/* Driver documents (private; administrators only)                      */
/* ------------------------------------------------------------------ */

export const DOCUMENT_MIME_TYPES = ['application/pdf', 'image/png', 'image/jpeg'] as const;
export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;

export interface NewDocumentInput {
  driverId: string;
  typeId: string;
  fileName: string;
  mimeType: DriverDocument['mimeType'];
  sizeBytes: number;
  storageKey: string;
  expiresOn: string | null;
  uploadedBy: string;
}

export function addDriverDocument(db: AppDatabase, input: NewDocumentInput, now: number): Result<DriverDocument> {
  if (!db.drivers.some((d) => d.id === input.driverId)) return fail('Driver not found.', 'not_found');
  const type = db.documentTypes.find((t) => t.id === input.typeId && t.active);
  if (!type) return fail('Select a document type.', 'validation');
  if (!(DOCUMENT_MIME_TYPES as readonly string[]).includes(input.mimeType)) return fail('Upload a PDF, PNG or JPEG file.', 'validation');
  if (!(input.sizeBytes > 0) || input.sizeBytes > MAX_DOCUMENT_BYTES) return fail('The file must be smaller than 5 MB.', 'validation');
  if (input.expiresOn && !isValidDate(input.expiresOn)) return fail('Enter a valid expiration date.', 'validation');
  if (type.hasExpiry && !input.expiresOn) return fail(`Enter the expiration date for the ${type.name}.`, 'validation');
  const fileName = input.fileName.replace(/[\\/]/g, '_').replace(/[^\w .()-]/g, '').trim().slice(0, 120) || 'document';
  const doc: DriverDocument = {
    id: newId('DOC'),
    driverId: input.driverId,
    typeId: type.id,
    fileName,
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
    storageKey: input.storageKey,
    uploadedAt: now,
    uploadedBy: input.uploadedBy,
    expiresOn: input.expiresOn,
    status: 'pending',
    reviewedAt: null,
    note: '',
  };
  db.driverDocuments.push(doc);
  return ok(doc);
}

export function reviewDriverDocument(db: AppDatabase, docId: string, patch: { status: DocumentStatus; expiresOn: string | null; note: string }, now: number): Result<DriverDocument> {
  const doc = db.driverDocuments.find((d) => d.id === docId);
  if (!doc) return fail('Document not found.', 'not_found');
  if (patch.expiresOn && !isValidDate(patch.expiresOn)) return fail('Enter a valid expiration date.', 'validation');
  const type = db.documentTypes.find((t) => t.id === doc.typeId);
  if (type?.hasExpiry && !patch.expiresOn) return fail(`Enter the expiration date for the ${type.name}.`, 'validation');
  doc.expiresOn = patch.expiresOn;
  doc.note = patch.note.trim().slice(0, 300);
  if (doc.status !== patch.status) {
    doc.status = patch.status;
    doc.reviewedAt = patch.status === 'pending' ? null : now;
  }
  return ok(doc);
}

export function deleteDriverDocument(db: AppDatabase, docId: string): Result<DriverDocument> {
  const i = db.driverDocuments.findIndex((d) => d.id === docId);
  if (i < 0) return fail('Document not found.', 'not_found');
  const [removed] = db.driverDocuments.splice(i, 1);
  return ok(removed);
}

/** Adds or edits a document type. Types in use cannot be removed, only made inactive. */
export function upsertDocumentType(db: AppDatabase, input: { id: string; name: string; required: boolean; hasExpiry: boolean; active: boolean }): Result<DocumentType> {
  const name = input.name.trim();
  if (name.length < 2 || name.length > 60) return fail('Enter a document name (2–60 characters).', 'validation');
  if (db.documentTypes.some((t) => t.id !== input.id && t.name.toLowerCase() === name.toLowerCase())) return fail(`“${name}” already exists.`, 'validation');
  const existing = input.id ? db.documentTypes.find((t) => t.id === input.id) : undefined;
  if (input.id && !existing) return fail('Document type not found.', 'not_found');
  const next: DocumentType = { id: existing?.id ?? newId('DT'), name, required: input.required, hasExpiry: input.hasExpiry, active: input.active };
  if (existing) Object.assign(existing, next);
  else db.documentTypes.push(next);
  return ok(next);
}

export function setDriverAccountStatus(db: AppDatabase, driverId: string, status: User['accountStatus']): Result<Driver> {
  const driver = db.drivers.find((d) => d.id === driverId);
  const user = driver && db.users.find((u) => u.id === driver.userId);
  if (!driver || !user) return fail('Driver not found.');
  if (status === 'deactivated' && driverOpenTrip(db, driverId)) return fail('This driver has an active trip. It must end before deactivation.');
  user.accountStatus = status;
  if (status === 'deactivated') driver.dutyStatus = 'off_duty';
  return ok(driver);
}

export function upsertVehicle(db: AppDatabase, input: Vehicle, isNew: boolean): Result<Vehicle> {
  const id = input.id.trim().toUpperCase();
  if (!/^J-\d{3,}$/.test(id)) return fail('Unit number must look like J-025.');
  if (!input.plateNumber.trim()) return fail('Enter the plate number.');
  const route = db.routes.find((r) => r.id === input.routeId);
  if (!route) return fail('Select a route.');
  if (!route.variants.some((v) => v.id === input.variantId)) return fail('Select a route service/variant.');
  const existing = db.vehicles.find((v) => v.id === id);
  if (isNew && existing) return fail(`Jeepney ${id} already exists.`);
  if (!isNew && !existing) return fail('Jeepney not found.');
  const openTrip = db.trips.find((t) => t.vehicleId === id && isOpenTrip(t));
  if (existing && openTrip && (existing.routeId !== input.routeId || input.status !== 'active')) {
    return fail(`${id} has an active trip; route and status changes must wait until it ends.`);
  }
  const plate = input.plateNumber.trim().toUpperCase();
  if (plate.length > 12) return fail('Plate number is too long.');
  if (db.vehicles.some((v) => v.id !== id && v.plateNumber.toUpperCase() === plate)) return fail(`Plate ${plate} is already registered to another jeepney.`);
  if (!['active', 'maintenance', 'inactive'].includes(input.status)) return fail('Select a status.');
  const operatorId = input.operatorId || null;
  if (operatorId) {
    const op = db.operators.find((o) => o.id === operatorId);
    if (!op) return fail('Selected operator not found.', 'validation');
    if (op.status !== 'active' && existing?.operatorId !== op.id) return fail(`Operator ${op.fullName} is marked inactive. Reactivate the operator record first.`, 'validation');
    if (op.cooperativeId !== route.cooperativeId) {
      const opCoop = db.cooperatives.find((c) => c.id === op.cooperativeId)?.name ?? op.cooperativeId;
      const routeCoop = db.cooperatives.find((c) => c.id === route.cooperativeId)?.name ?? route.cooperativeId;
      return fail(`${op.fullName} is associated with ${opCoop}, but this route belongs to ${routeCoop}. Choose an operator of ${routeCoop} or update the operator record.`, 'validation');
    }
  }
  const next: Vehicle = { id, plateNumber: plate, cooperativeId: route.cooperativeId, routeId: route.id, variantId: input.variantId, status: input.status, operatorId };
  if (existing) Object.assign(existing, next);
  else db.vehicles.push(next);
  // Keep the assigned driver's route consistent with the vehicle.
  for (const d of db.drivers) {
    if (d.vehicleId === id) {
      d.routeId = next.routeId;
      d.cooperativeId = next.cooperativeId;
    }
  }
  return ok(next);
}

/* ------------------------------------------------------------------ */
/* Registered jeepney operators (separate records; no login accounts)   */
/* ------------------------------------------------------------------ */

export interface OperatorInput {
  id: string;
  fullName: string;
  registrationRef: string;
  contactNumber: string;
  email: string;
  cooperativeId: string;
  status: VehicleOperator['status'];
  note: string;
}

export function upsertOperator(db: AppDatabase, input: OperatorInput, now: number): Result<VehicleOperator> {
  const fullName = input.fullName.trim();
  if (fullName.length < 2) return fail('Enter the operator’s full name (or registered business name).', 'validation');
  if (fullName.length > 120) return fail('Operator name is too long.', 'validation');
  const ref = input.registrationRef.trim();
  if (ref.length > 60) return fail('Operator record reference is too long.', 'validation');
  if (input.contactNumber.trim() && !CONTACT_RE.test(input.contactNumber.trim())) return fail('Enter a valid contact number, e.g. 09171234567.', 'validation');
  if (input.email.trim() && !EMAIL_RE.test(input.email.trim())) return fail('Enter a valid e-mail address.', 'validation');
  if (!db.cooperatives.some((c) => c.id === input.cooperativeId)) return fail('Select the cooperative this operator is associated with.', 'validation');
  if (!['active', 'inactive'].includes(input.status)) return fail('Select a status.', 'validation');
  const existing = input.id ? db.operators.find((o) => o.id === input.id) : undefined;
  if (input.id && !existing) return fail('Operator not found.', 'not_found');
  if (ref && db.operators.some((o) => o.id !== existing?.id && o.registrationRef.trim().toLowerCase() === ref.toLowerCase())) {
    return fail(`Operator record reference “${ref}” is already used by another operator.`, 'validation');
  }
  if (existing && existing.cooperativeId !== input.cooperativeId) {
    const linked = db.vehicles.filter((v) => v.operatorId === existing.id && v.cooperativeId !== input.cooperativeId);
    if (linked.length) return fail(`${existing.fullName} still has jeepneys in the current cooperative (${linked.map((v) => v.id).join(', ')}). Reassign them first.`, 'conflict');
  }
  const next: VehicleOperator = {
    id: existing?.id ?? nextSequentialId(db.operators.map((o) => o.id), 'OPR'),
    fullName,
    registrationRef: ref,
    contactNumber: input.contactNumber.trim(),
    email: input.email.trim() || null,
    cooperativeId: input.cooperativeId,
    status: input.status,
    createdAt: existing?.createdAt ?? now,
    note: input.note.trim().slice(0, 300),
  };
  if (existing) Object.assign(existing, next);
  else db.operators.push(next);
  return ok(next);
}

/** "OPR-006" after "OPR-005": readable IDs administrators can quote on the phone. */
function nextSequentialId(ids: string[], prefix: string): string {
  const max = ids.reduce((m, id) => Math.max(m, Number(id.match(new RegExp(`^${prefix}-(\\d+)$`))?.[1] ?? 0)), 0);
  return `${prefix}-${String(max + 1).padStart(3, '0')}`;
}

/* ------------------------------------------------------------------ */
/* Primary (permanent) driver of a jeepney                              */
/* ------------------------------------------------------------------ */

/** "YYYY-MM-DD" in Philippine time → epoch ms of that day's start. */
export function phDateStart(ymd: string): number {
  return new Date(`${ymd}T00:00:00+08:00`).getTime();
}

/**
 * Makes `driverId` the primary driver of `vehicleId` (or removes the primary driver with null),
 * keeping both drivers' assignment histories. `effectiveDate` (YYYY-MM-DD) may be today or earlier.
 */
export function assignPrimaryDriver(db: AppDatabase, vehicleId: string, driverId: string | null, effectiveDate: string | null, now: number): Result<Driver | null> {
  const vehicle = db.vehicles.find((v) => v.id === vehicleId);
  if (!vehicle) return fail('Jeepney not found.', 'not_found');
  const current = db.drivers.find((d) => d.vehicleId === vehicleId);
  if ((current?.id ?? null) === driverId) return ok(current ?? null);
  let at = now;
  if (effectiveDate) {
    if (!isValidDate(effectiveDate)) return fail('Enter a valid assignment effective date.', 'validation');
    const start = phDateStart(effectiveDate);
    if (start > now) return fail('The assignment effective date cannot be in the future. Record the assignment on the day it takes effect.', 'validation');
    at = Math.min(now, start);
  }
  if (current && driverOpenTrip(db, current.id)) return fail(`${current.fullName} has an active trip on ${vehicleId}. The primary driver can change after it ends.`, 'conflict');
  let target: Driver | undefined;
  if (driverId) {
    target = db.drivers.find((d) => d.id === driverId);
    if (!target) return fail('Selected driver not found.', 'validation');
    const user = db.users.find((u) => u.id === target!.userId);
    if (user?.accountStatus !== 'active') return fail(`${target.fullName}’s account is deactivated.`, 'validation');
    if (target.vehicleId && target.vehicleId !== vehicleId) return fail(`${target.fullName} is already the primary driver of ${target.vehicleId}. Change that assignment from their driver record first.`, 'conflict');
    if (driverOpenTrip(db, target.id)) return fail(`${target.fullName} has an active trip. Assign them after it ends.`, 'conflict');
  }
  // An assignment cannot end before it started: never back-date past the open periods.
  const openStarts = db.vehicleAssignments.filter((a) => a.endedAt === null && (a.driverId === current?.id || a.driverId === target?.id)).map((a) => a.startedAt);
  at = Math.max(at, ...openStarts);
  if (current) setAssignment(db, current, null, at);
  if (target) setAssignment(db, target, vehicleId, at);
  return ok(target ?? null);
}

/* ------------------------------------------------------------------ */
/* Jeepney supporting records (none assumed mandatory)                  */
/* ------------------------------------------------------------------ */

export interface VehicleRecordInput {
  vehicleId: string;
  recordType: string;
  reference: string;
  expiresOn: string | null;
  status: DocumentStatus;
  note: string;
  file?: { fileName: string; mimeType: DriverDocument['mimeType']; sizeBytes: number; storageKey: string } | null;
}

function vehicleRecordProblem(r: { recordType: string; reference: string; expiresOn: string | null; status: string; note: string }): string {
  if (r.recordType.trim().length < 2 || r.recordType.trim().length > 80) return 'Enter the record type (e.g. the document’s name as written on it).';
  if (r.reference.trim().length > 60) return 'Record reference is too long.';
  if (r.expiresOn && !isValidDate(r.expiresOn)) return 'Enter a valid expiration date.';
  if (!['pending', 'verified', 'rejected'].includes(r.status)) return 'Select a verification status.';
  if (r.note.trim().length > 300) return 'Note is too long.';
  return '';
}

export function addVehicleRecord(db: AppDatabase, input: VehicleRecordInput, now: number): Result<VehicleRecord> {
  if (!db.vehicles.some((v) => v.id === input.vehicleId)) return fail('Jeepney not found.', 'not_found');
  const problem = vehicleRecordProblem(input);
  if (problem) return fail(problem, 'validation');
  if (input.file) {
    if (!(DOCUMENT_MIME_TYPES as readonly string[]).includes(input.file.mimeType)) return fail('Upload a PDF, PNG or JPEG file.', 'validation');
    if (!(input.file.sizeBytes > 0) || input.file.sizeBytes > MAX_DOCUMENT_BYTES) return fail('The file must be smaller than 5 MB.', 'validation');
  }
  const rec: VehicleRecord = {
    id: newId('VREC'),
    vehicleId: input.vehicleId,
    recordType: input.recordType.trim(),
    reference: input.reference.trim(),
    expiresOn: input.expiresOn || null,
    status: input.status,
    note: input.note.trim(),
    createdAt: now,
    reviewedAt: input.status === 'pending' ? null : now,
    fileName: input.file ? input.file.fileName.replace(/[\\/]/g, '_').replace(/[^\w .()-]/g, '').trim().slice(0, 120) || 'record' : null,
    mimeType: input.file?.mimeType ?? null,
    sizeBytes: input.file?.sizeBytes ?? null,
    storageKey: input.file?.storageKey ?? null,
  };
  db.vehicleRecords.push(rec);
  return ok(rec);
}

export function updateVehicleRecord(db: AppDatabase, id: string, patch: { recordType: string; reference: string; expiresOn: string | null; status: DocumentStatus; note: string }, now: number): Result<VehicleRecord> {
  const rec = db.vehicleRecords.find((r) => r.id === id);
  if (!rec) return fail('Record not found.', 'not_found');
  const problem = vehicleRecordProblem(patch);
  if (problem) return fail(problem, 'validation');
  rec.recordType = patch.recordType.trim();
  rec.reference = patch.reference.trim();
  rec.expiresOn = patch.expiresOn || null;
  rec.note = patch.note.trim();
  if (rec.status !== patch.status) {
    rec.status = patch.status;
    rec.reviewedAt = patch.status === 'pending' ? null : now;
  }
  return ok(rec);
}

export function deleteVehicleRecord(db: AppDatabase, id: string): Result<VehicleRecord> {
  const i = db.vehicleRecords.findIndex((r) => r.id === id);
  if (i < 0) return fail('Record not found.', 'not_found');
  const [removed] = db.vehicleRecords.splice(i, 1);
  return ok(removed);
}

/* ------------------------------------------------------------------ */
/* Jeepney registration (one transaction: unit + operator + driver + records) */
/* ------------------------------------------------------------------ */

export interface RegisterVehicleInput {
  vehicle: Vehicle;
  /** Create a new operator record instead of selecting an existing one. */
  newOperator?: Omit<OperatorInput, 'id' | 'cooperativeId' | 'status'> | null;
  primaryDriverId?: string | null;
  assignmentEffectiveDate?: string | null;
  records?: Omit<VehicleRecordInput, 'vehicleId' | 'file'>[];
}

export function registerVehicle(db: AppDatabase, input: RegisterVehicleInput, now: number): Result<Vehicle> {
  const route = db.routes.find((r) => r.id === input.vehicle.routeId);
  if (!route) return fail('Select a route.');
  let operatorId = input.vehicle.operatorId || null;
  if (input.newOperator) {
    const op = upsertOperator(db, { ...input.newOperator, id: '', cooperativeId: route.cooperativeId, status: 'active' }, now);
    if (!op.ok) return op;
    operatorId = op.value.id;
  }
  const v = upsertVehicle(db, { ...input.vehicle, operatorId }, true);
  if (!v.ok) return v;
  if (input.primaryDriverId) {
    const a = assignPrimaryDriver(db, v.value.id, input.primaryDriverId, input.assignmentEffectiveDate ?? null, now);
    if (!a.ok) return a as Result<never>;
  }
  for (const r of input.records ?? []) {
    if (!r.recordType.trim() && !r.reference.trim()) continue; // an untouched empty row
    const added = addVehicleRecord(db, { ...r, vehicleId: v.value.id }, now);
    if (!added.ok) return fail(`Supporting record “${r.recordType || 'untitled'}”: ${added.error}`, 'validation');
  }
  return ok(v.value);
}

/* ------------------------------------------------------------------ */
/* Temporary substitute-driver authorisations                           */
/* ------------------------------------------------------------------ */

export interface AuthorizationInput {
  vehicleId: string;
  substituteDriverId: string;
  reason: string;
  startsAt: number;
  endsAt: number;
}

const MAX_AUTHORIZATION_MS = 31 * 24 * 3600_000;

export function createDriverAuthorization(db: AppDatabase, input: AuthorizationInput, authorizedBy: string, now: number): Result<DriverAuthorization> {
  const vehicle = db.vehicles.find((v) => v.id === input.vehicleId);
  if (!vehicle) return fail('Jeepney not found.', 'not_found');
  const sub = db.drivers.find((d) => d.id === input.substituteDriverId);
  if (!sub) return fail('Select the substitute driver.', 'validation');
  const subUser = db.users.find((u) => u.id === sub.userId);
  if (subUser?.accountStatus !== 'active') return fail(`${sub.fullName}’s account is deactivated.`, 'validation');
  const primary = db.drivers.find((d) => d.vehicleId === vehicle.id) ?? null;
  if (primary?.id === sub.id) return fail(`${sub.fullName} is already the primary driver of ${vehicle.id}.`, 'validation');
  const reason = input.reason.trim();
  if (reason.length < 3) return fail('Enter the replacement reason (e.g. primary driver on leave).', 'validation');
  if (reason.length > 300) return fail('Replacement reason is too long.', 'validation');
  if (!Number.isFinite(input.startsAt) || !Number.isFinite(input.endsAt)) return fail('Enter the start and end of the authorisation.', 'validation');
  if (input.startsAt < now - 10 * 60_000) return fail('The authorisation cannot start in the past.', 'validation');
  if (input.endsAt <= input.startsAt) return fail('The authorisation must end after it starts.', 'validation');
  if (input.endsAt - input.startsAt > MAX_AUTHORIZATION_MS) return fail('A temporary authorisation can last at most 31 days. Change the primary driver for longer arrangements.', 'validation');
  const startsAt = Math.max(input.startsAt, now - 10 * 60_000);
  const overlaps = (a: DriverAuthorization) => a.revokedAt === null && a.startsAt < input.endsAt && startsAt < a.endsAt;
  const vehicleClash = db.driverAuthorizations.find((a) => a.vehicleId === vehicle.id && overlaps(a));
  if (vehicleClash) return fail(`${vehicle.id} already has a substitute authorisation in that period (${db.drivers.find((d) => d.id === vehicleClash.substituteDriverId)?.fullName ?? vehicleClash.substituteDriverId}).`, 'conflict');
  const driverClash = db.driverAuthorizations.find((a) => a.substituteDriverId === sub.id && overlaps(a));
  if (driverClash) return fail(`${sub.fullName} is already authorised to substitute on ${driverClash.vehicleId} in that period.`, 'conflict');
  if (startsAt <= now) {
    const vehicleTrip = db.trips.find((t) => t.vehicleId === vehicle.id && isOpenTrip(t));
    if (vehicleTrip) return fail(`${vehicle.id} has an active trip (${vehicleTrip.id}). The substitute can be authorised after it ends.`, 'conflict');
    const subTrip = driverOpenTrip(db, sub.id);
    if (subTrip) return fail(`${sub.fullName} has an active trip on ${subTrip.vehicleId}. Authorise them after it ends.`, 'conflict');
  }
  const auth: DriverAuthorization = {
    id: newId('AUTH'),
    vehicleId: vehicle.id,
    primaryDriverId: primary?.id ?? null,
    substituteDriverId: sub.id,
    cooperativeId: vehicle.cooperativeId,
    operatorId: vehicle.operatorId ?? null,
    reason,
    startsAt,
    endsAt: input.endsAt,
    authorizedBy,
    createdAt: now,
    revokedAt: null,
    revokedBy: null,
  };
  db.driverAuthorizations.push(auth);
  const when = `${fmtDateTime(startsAt)} – ${fmtDateTime(input.endsAt)}`;
  pushAdmin(db, { type: 'account', title: `Substitute driver authorised for ${vehicle.id}`, message: `${sub.fullName} (${sub.id}) replaces ${primary?.fullName ?? 'the unassigned unit'} · ${when}. Reason: ${reason}`, tripId: null, createdAt: now });
  pushUser(db, { userId: sub.userId, kind: 'system', title: `Authorised to drive ${vehicle.id}`, body: `The LCC Terminal Administrator authorised you as substitute driver of ${vehicle.id} (${vehicle.plateNumber}), ${when}.`, tripId: null, waitingSignalId: null, createdAt: now });
  if (primary) pushUser(db, { userId: primary.userId, kind: 'system', title: `${vehicle.id} assigned to a substitute`, body: `${sub.fullName} is authorised to drive ${vehicle.id}, ${when}. You cannot start trips on it during this period.`, tripId: null, waitingSignalId: null, createdAt: now });
  return ok(auth);
}

export function revokeDriverAuthorization(db: AppDatabase, id: string, revokedBy: string, now: number): Result<DriverAuthorization> {
  const a = db.driverAuthorizations.find((x) => x.id === id);
  if (!a) return fail('Authorisation not found.', 'not_found');
  const status = authorizationStatus(a, now);
  if (status === 'revoked' || status === 'ended') return fail('This authorisation has already ended.', 'state');
  const trip = db.trips.find((t) => t.vehicleId === a.vehicleId && t.driverId === a.substituteDriverId && isOpenTrip(t));
  if (trip) return fail(`The substitute has an active trip on ${a.vehicleId} (${trip.id}). End it before ending the authorisation.`, 'conflict');
  a.revokedAt = now;
  a.revokedBy = revokedBy;
  if (status === 'active') a.endsAt = Math.min(a.endsAt, now);
  const sub = db.drivers.find((d) => d.id === a.substituteDriverId);
  pushAdmin(db, { type: 'account', title: `Substitute authorisation ended for ${a.vehicleId}`, message: `${sub?.fullName ?? a.substituteDriverId} is no longer authorised to drive ${a.vehicleId}.`, tripId: null, createdAt: now });
  if (sub) pushUser(db, { userId: sub.userId, kind: 'system', title: `Authorisation for ${a.vehicleId} ended`, body: `You are no longer authorised to drive ${a.vehicleId}.`, tripId: null, waitingSignalId: null, createdAt: now });
  return ok(a);
}

const TIME_RE = /^(0?[1-9]|1[0-2]):[0-5]\d\s?(AM|PM)$/i;

export function parseDepartureList(text: string): Result<string[]> {
  const items = text.split(',').map((s) => s.trim()).filter(Boolean);
  for (const it of items) if (!TIME_RE.test(it)) return fail(`"${it}" is not a valid time. Use the format 6:30 AM.`);
  return ok(items.map((s) => s.toUpperCase().replace(/\s?(AM|PM)$/, ' $1')));
}

export function upsertVariant(db: AppDatabase, routeId: string, variant: RouteVariant): Result<RouteVariant> {
  const route = db.routes.find((r) => r.id === routeId);
  if (!route) return fail('Route not found.');
  if (!variant.name.trim()) return fail('Enter a service name.');
  const existing = route.variants.find((v) => v.id === variant.id);
  if (existing) Object.assign(existing, variant);
  else route.variants.push({ ...variant, id: variant.id || newId('VAR'), routeId });
  return ok(variant);
}

export function upsertViolation(db: AppDatabase, v: Violation, now: number): Result<Violation> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date)) return fail('Enter the violation date.');
  if (!v.driverId && !v.vehicleId) return fail('Link the violation to a driver and/or jeepney.');
  if (!v.type.trim()) return fail('Enter the violation type.');
  const existing = db.violations.find((x) => x.id === v.id);
  if (existing) Object.assign(existing, v);
  else db.violations.unshift({ ...v, id: v.id || newId('VIO'), recordedAt: now });
  return ok(v);
}

export function updateCooperative(db: AppDatabase, input: Pick<Cooperative, 'id' | 'name' | 'chairmanName' | 'contactNumber'>): Result<Cooperative> {
  const c = db.cooperatives.find((x) => x.id === input.id);
  if (!c) return fail('Cooperative not found.', 'not_found');
  const name = input.name.trim();
  if (name.length < 3) return fail('Enter the cooperative’s official name.');
  const phone = (input.contactNumber ?? '').replace(/[\s-]/g, '');
  if (phone && !/^[+\d()]{7,16}$/.test(phone)) return fail('Enter a valid contact number.');
  c.name = name.slice(0, 120);
  c.chairmanName = input.chairmanName?.trim().slice(0, 120) || null;
  c.contactNumber = input.contactNumber?.trim().slice(0, 30) || null;
  return ok(c);
}

export function markUserNotificationsRead(db: AppDatabase, userId: string, ids: string[]): Result<number> {
  let n = 0;
  for (const x of db.userNotifications) {
    if (x.userId === userId && ids.includes(x.id) && !x.read) {
      x.read = true;
      n++;
    }
  }
  return ok(n);
}

export function markAdminNotificationsRead(db: AppDatabase, ids: string[]): Result<number> {
  let n = 0;
  for (const x of db.adminNotifications) {
    if (ids.includes(x.id) && !x.read) {
      x.read = true;
      n++;
    }
  }
  return ok(n);
}

const SETTING_LIMITS: Record<keyof SystemSettings, [number, number]> = {
  waitingSignalTtlMin: [1, 240],
  waitingRateLimitSec: [5, 3600],
  maxLocationAccuracyM: [5, 2000],
  maxDistanceFromRouteKm: [0.1, 20],
  staleGpsAfterSec: [10, 3600],
  gpsUnavailableAfterSec: [20, 86400],
  shareLinkTtlMin: [5, 1440],
  approachingWithinKm: [0.1, 20],
};

export function updateSettings(db: AppDatabase, patch: Partial<SystemSettings>): Result<SystemSettings> {
  const next = { ...db.settings };
  for (const key of Object.keys(SETTING_LIMITS) as (keyof SystemSettings)[]) {
    if (patch[key] === undefined) continue;
    const val = Number(patch[key]);
    const [min, max] = SETTING_LIMITS[key];
    if (!Number.isFinite(val) || val < min || val > max) return fail(`Value for ${key} must be between ${min} and ${max}.`, 'validation');
    next[key] = val;
  }
  if (next.staleGpsAfterSec >= next.gpsUnavailableAfterSec) return fail('"Stale" threshold must be shorter than "GPS unavailable" threshold.');
  db.settings = next;
  return ok(next);
}
