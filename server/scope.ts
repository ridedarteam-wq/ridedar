/**
 * Role-scoped views of the database. The browser only ever receives what its role may see:
 *
 * - Commuter: public route/trip data, the PUBLIC identification of drivers on active trips (name
 *   only: no licence, contact, e-mail or documents), plus their OWN waiting signals, shares and
 *   notifications.
 * - Driver: their own record, vehicle and trips; waiting pins ONLY for their own trips (without
 *   any commuter identity); their own notifications.
 * - Administrator: operational records; waiting signals as counts only (no locations); never
 *   commuter personal data, share links or password hashes.
 */
import type { AppDatabase, Driver, DriverDocument, PublicConfig, SafeUser, Snapshot, Trip, User, Vehicle, VehicleRecord, WaitingSignal } from '../src/types';
import { isOpenTrip } from '../src/lib/trips';
import { effectiveAssignment } from '../src/services/rules';

/**
 * The only driver fields a commuter or Trusted Contact may see: identification for safety.
 * Licence, contact details, e-mail and documents are removed.
 */
export function publicDriver(d: Driver): Driver {
  return {
    id: d.id,
    userId: '',
    fullName: d.fullName,
    licenseNumber: '',
    contactNumber: '',
    email: null,
    licenseExpiry: null,
    restrictionCodes: '',
    cooperativeId: d.cooperativeId,
    vehicleId: d.vehicleId,
    routeId: d.routeId,
    dutyStatus: d.dutyStatus,
    createdAt: 0,
  };
}

/** Document metadata without the server-side storage name. */
const documentMeta = (d: DriverDocument): DriverDocument => ({ ...d, storageKey: '' });
const vehicleRecordMeta = (r: VehicleRecord): VehicleRecord => ({ ...r, storageKey: r.storageKey ? 'stored' : null });

/** Public jeepney identification: the registered operator link is private (administrators only). */
const publicVehicle = (v: Vehicle): Vehicle => ({ ...v, operatorId: null });

export function safeUser(u: User): SafeUser {
  const { passwordHash: _omit, ...rest } = u;
  void _omit;
  return rest;
}

function base(db: AppDatabase, config: PublicConfig, now: number): Snapshot {
  return {
    schemaVersion: db.schemaVersion,
    seededAt: db.seededAt,
    serverTime: now,
    config,
    settings: db.settings,
    routes: db.routes,
    cooperatives: db.cooperatives,
    users: [],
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

const anonymousSignal = (w: WaitingSignal): WaitingSignal => ({ ...w, commuterId: '' });

export function snapshotFor(db: AppDatabase, user: User, config: PublicConfig, now: number): Snapshot {
  const snap = base(db, config, now);
  snap.users = [safeUser(user)];

  if (user.role === 'commuter') {
    const mySignals = db.waitingSignals.filter((w) => w.commuterId === user.id);
    const myShares = db.shares.filter((s) => s.commuterId === user.id);
    const referenced = new Set([...mySignals.map((w) => w.tripId), ...myShares.map((s) => s.tripId)]);
    snap.trips = db.trips.filter((t) => isOpenTrip(t) || referenced.has(t.id));
    snap.vehicles = db.vehicles.map(publicVehicle);
    const driverIds = new Set(snap.trips.map((t) => t.driverId));
    snap.drivers = db.drivers.filter((d) => driverIds.has(d.id)).map(publicDriver);
    snap.waitingSignals = mySignals.slice(-50);
    snap.shares = myShares.slice(-50);
    const shareIds = new Set(snap.shares.map((s) => s.id));
    snap.shareAccessLog = db.shareAccessLog.filter((a) => shareIds.has(a.shareId));
    snap.userNotifications = db.userNotifications.filter((n) => n.userId === user.id).slice(0, 100);
    return snap;
  }

  if (user.role === 'driver') {
    const driver = db.drivers.find((d) => d.userId === user.id);
    if (!driver) return snap;
    snap.drivers = [driver]; // the driver's own record
    // Their primary jeepney plus any jeepney they are currently authorised to drive as a substitute.
    const effective = effectiveAssignment(db, driver.id, now);
    const myVehicles = new Set([driver.vehicleId, effective.vehicleId].filter(Boolean));
    snap.vehicles = db.vehicles.filter((v) => myVehicles.has(v.id)).map(publicVehicle);
    snap.vehicleAssignments = db.vehicleAssignments.filter((a) => a.driverId === driver.id);
    snap.driverAuthorizations = db.driverAuthorizations.filter((a) => a.substituteDriverId === driver.id || a.primaryDriverId === driver.id);
    const mine = (t: Trip) => t.driverId === driver.id || (myVehicles.has(t.vehicleId) && isOpenTrip(t));
    snap.trips = db.trips.filter(mine);
    const myTripIds = new Set(snap.trips.filter((t) => t.driverId === driver.id).map((t) => t.id));
    snap.waitingSignals = db.waitingSignals.filter((w) => myTripIds.has(w.tripId) && w.driverId === driver.id).map(anonymousSignal);
    snap.userNotifications = db.userNotifications.filter((n) => n.userId === user.id).slice(0, 100);
    return snap;
  }

  // Administrator
  snap.users = db.users.filter((u) => u.role !== 'commuter').map(safeUser);
  snap.commuterCount = db.users.filter((u) => u.role === 'commuter').length;
  snap.vehicles = db.vehicles;
  snap.operators = db.operators;
  snap.drivers = db.drivers;
  snap.vehicleAssignments = db.vehicleAssignments;
  snap.driverAuthorizations = db.driverAuthorizations;
  snap.vehicleRecords = db.vehicleRecords.map(vehicleRecordMeta);
  snap.documentTypes = db.documentTypes;
  snap.driverDocuments = db.driverDocuments.map(documentMeta);
  snap.trips = db.trips;
  // Counts only: admins never see where a commuter is waiting.
  snap.waitingSignals = db.waitingSignals.map((w) => ({ ...anonymousSignal(w), coordinates: [0, 0], areaLabel: 'Hidden from administrators', accuracy: 0 }));
  snap.violations = db.violations;
  snap.adminNotifications = db.adminNotifications.slice(0, 300);
  return snap;
}

/** Read-only data for a Trusted Contact link: only the trip and the fields the commuter chose. */
export function sharedTripView(db: AppDatabase, shareId: string, config: PublicConfig, now: number) {
  const share = db.shares.find((s) => s.id === shareId)!;
  const trip = db.trips.find((t) => t.id === share.tripId);
  const route = trip && db.routes.find((r) => r.id === trip.routeId);
  if (!trip || !route) return null;
  const snap = base(db, config, now);
  snap.routes = [route];
  snap.cooperatives = [];
  // Trip details (if the commuter chose to share them) include the jeepney's plate and the driver's
  // public name, so a trusted contact can identify the vehicle in an emergency.
  const identify = share.fields.tripDetails;
  snap.trips = [{ ...trip, driverId: identify ? trip.driverId : '' }];
  snap.vehicles = db.vehicles.filter((v) => v.id === trip.vehicleId).map((v) => ({ ...publicVehicle(v), plateNumber: identify ? v.plateNumber : '' }));
  snap.drivers = identify ? db.drivers.filter((d) => d.id === trip.driverId).map(publicDriver) : [];
  snap.cooperatives = identify ? db.cooperatives.filter((c) => c.id === route.cooperativeId) : [];
  return {
    share: {
      contactLabel: share.contactLabel,
      fields: share.fields,
      commuterLocation: share.fields.myLocation ? share.commuterLocation : null,
      createdAt: share.createdAt,
      expiresAt: share.expiresAt,
    },
    view: snap,
  };
}
