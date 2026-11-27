/**
 * RideDar domain models.
 *
 * Coordinates are always stored as [longitude, latitude] (Mapbox / GeoJSON order).
 * Timestamps are epoch milliseconds (number) so they serialise cleanly to storage / JSON APIs.
 */

export type LngLat = [number, number];

/* ------------------------------------------------------------------ */
/* Accounts                                                             */
/* ------------------------------------------------------------------ */

/** RideDar has exactly three authenticated roles. Trusted Contacts do not have accounts. */
export type Role = 'commuter' | 'driver' | 'admin';

export interface User {
  id: string;
  role: Role;
  /** Commuter: email. Driver: driver ID (e.g. DRV-014). Admin: username. */
  login: string;
  fullName: string;
  phone?: string;
  /** scrypt hash produced on the server. Never sent to the browser (see SafeUser). */
  passwordHash: string;
  createdAt: number;
  accountStatus: 'active' | 'deactivated';
  /** Set for administrator-issued temporary passwords; the user must choose a new one before continuing. */
  mustChangePassword?: boolean;
  lastLoginAt?: number | null;
}

/** A user record as the server sends it to a browser: never includes the password hash. */
export type SafeUser = Omit<User, 'passwordHash'>;

/** The three separate sign-in areas. Each has its own session cookie. */
export type Portal = Role;

/* ------------------------------------------------------------------ */
/* Cooperatives, routes, vehicles, drivers                              */
/* ------------------------------------------------------------------ */

export interface Cooperative {
  id: string;
  name: string;
  /** Never invented. `null` means "not yet recorded" and the UI says so. */
  chairmanName: string | null;
  contactNumber: string | null;
  routeId: string;
}

/**
 * OUTBOUND: LCC Transport Terminal, Naga City -> municipality.
 * INBOUND:  municipality -> LCC Transport Terminal, Naga City.
 */
export type RouteDirection = 'outbound' | 'inbound';

export interface RouteStop {
  id: string;
  name: string;
  /** Municipality / city the stop belongs to, used for coarse area labels. */
  locality: string;
  /** Approximate point for demonstration. Not a surveyed stop location. */
  coordinates: LngLat;
}

export interface RouteGeometry {
  /** Ordered from LCC Terminal to the municipality (outbound order). */
  coordinates: LngLat[];
  /**
   * `false` means the line is a schematic demonstration line between approximate places,
   * NOT the verified road alignment of the jeepney route. The UI must label it.
   */
  verified: boolean;
  sourceNote: string;
}

export interface RouteVariant {
  id: string;
  routeId: string;
  name: string;
  isRural: boolean;
  note: string;
  /** Free text supplied by the cooperative, e.g. "Mon, Wed, Fri". Empty = not recorded. */
  operatingDays: string;
  /** Confirmed departure times only. Empty array = "Schedule to be confirmed". */
  departures: Record<RouteDirection, string[]>;
}

export interface Route {
  id: string;
  municipality: string;
  /** e.g. "San Fernando ↔ Naga City" */
  name: string;
  cooperativeId: string;
  color: string;
  stops: RouteStop[];
  geometry: RouteGeometry;
  variants: RouteVariant[];
  /** Approximate one-way travel time used only for demo ETA and GPS simulation. */
  typicalDurationMin: number;
}

export interface Vehicle {
  /** Unit number, e.g. "J-014". */
  id: string;
  plateNumber: string;
  cooperativeId: string;
  routeId: string;
  variantId: string;
  status: 'active' | 'maintenance' | 'inactive';
  /**
   * The registered operator/owner (or authorised vehicle operator) of this unit: a reference to
   * `operators`, never a copied name. `null` = not yet recorded. PRIVATE: administrators only.
   */
  operatorId?: string | null;
}

/**
 * The registered operator/owner (or authorised operator) of one or more jeepneys. A separate record
 * from the cooperative, the drivers and the cooperative chairman. Operators have NO login account.
 * Administrators only: never sent to commuters, drivers or Trusted Contacts.
 */
export interface VehicleOperator {
  id: string;
  fullName: string;
  /** Operator record / franchise / registration reference, if the terminal has one. Free text. */
  registrationRef: string;
  /** Authorised contact details (private). */
  contactNumber: string;
  email: string | null;
  /** The cooperative this operator is associated with. */
  cooperativeId: string;
  status: 'active' | 'inactive';
  createdAt: number;
  note: string;
}

export type AuthorizationStatus = 'scheduled' | 'active' | 'ended' | 'revoked';

/**
 * Temporary substitute-driver authorisation: while active, `substituteDriverId` (who signs in with
 * their OWN account) is the current authorised driver of `vehicleId` instead of the primary driver.
 * Records are never deleted, so the assignment history is preserved.
 */
export interface DriverAuthorization {
  id: string;
  vehicleId: string;
  /** The jeepney's primary (permanently assigned) driver when the authorisation was made. */
  primaryDriverId: string | null;
  substituteDriverId: string;
  /** Snapshot of the links at authorisation time, for accountability if records change later. */
  cooperativeId: string;
  operatorId: string | null;
  reason: string;
  startsAt: number;
  endsAt: number;
  authorizedBy: string;
  createdAt: number;
  revokedAt: number | null;
  revokedBy: string | null;
}

/** A supporting record kept for a jeepney (e.g. its registration). None is assumed mandatory. */
export interface VehicleRecord {
  id: string;
  vehicleId: string;
  /** As written by the administrator, e.g. "Certificate of Registration". */
  recordType: string;
  reference: string;
  expiresOn: string | null;
  status: DocumentStatus;
  note: string;
  createdAt: number;
  reviewedAt: number | null;
  /** Optional scanned copy, stored privately like driver documents. */
  fileName: string | null;
  mimeType: DriverDocument['mimeType'] | null;
  sizeBytes: number | null;
  /** Server-side storage name. Never sent to browsers. */
  storageKey: string | null;
}

/**
 * Driver record. PUBLIC fields (shown to commuters for identification): id, fullName, cooperativeId,
 * vehicleId, routeId. Everything else is PRIVATE and only sent to administrators (and the driver).
 */
export interface Driver {
  /** Same as the driver's login ID, e.g. "DRV-014". */
  id: string;
  userId: string;
  fullName: string;
  licenseNumber: string;
  contactNumber: string;
  /** Optional e-mail on record (private). */
  email?: string | null;
  /** Licence expiration date, YYYY-MM-DD (private). */
  licenseExpiry?: string | null;
  /** Authorised vehicle restriction codes, as written on the licence, if recorded (private). */
  restrictionCodes?: string;
  cooperativeId: string;
  vehicleId: string | null;
  routeId: string | null;
  dutyStatus: 'on_duty' | 'off_duty';
  createdAt: number;
}

/** One period during which a driver was assigned to a jeepney. `endedAt === null` = current. */
export interface VehicleAssignment {
  id: string;
  driverId: string;
  vehicleId: string;
  startedAt: number;
  endedAt: number | null;
}

/** A kind of driver document the terminal/cooperative keeps (configurable by the administrator). */
export interface DocumentType {
  id: string;
  name: string;
  /** Marked as required by verified terminal/cooperative policy. Not assumed by default. */
  required: boolean;
  hasExpiry: boolean;
  active: boolean;
}

export type DocumentStatus = 'pending' | 'verified' | 'rejected';

/** Metadata of an uploaded driver document. The file itself is stored privately on the server. */
export interface DriverDocument {
  id: string;
  driverId: string;
  typeId: string;
  fileName: string;
  mimeType: 'application/pdf' | 'image/png' | 'image/jpeg';
  sizeBytes: number;
  /** Server-side storage name. Never sent to browsers. */
  storageKey: string;
  uploadedAt: number;
  uploadedBy: string;
  expiresOn: string | null;
  status: DocumentStatus;
  reviewedAt: number | null;
  note: string;
}

/* ------------------------------------------------------------------ */
/* Trips & GPS                                                          */
/* ------------------------------------------------------------------ */

export type GpsSource = 'device' | 'simulated';

export interface GPSLocation {
  coordinates: LngLat;
  /** Metres (95% radius as reported by the device / simulator). */
  accuracy: number;
  timestamp: number;
  source: GpsSource;
}

/**
 * Stored trip lifecycle.
 * - available: activated by the driver, at origin, not yet departed.
 * - in_transit: departed (driver confirmed Start Trip).
 * - completed: driver confirmed End Trip.
 * "Approaching", "Arrived" and "GPS Unavailable" are DERIVED display states (see lib/tripStatus.ts).
 */
export type TripLifecycle = 'available' | 'in_transit' | 'completed' | 'cancelled';

export type TripDisplayStatus =
  | 'available'
  | 'in_transit'
  | 'approaching'
  | 'arrived'
  | 'completed'
  | 'gps_unavailable'
  | 'cancelled';

export interface Trip {
  id: string;
  vehicleId: string;
  driverId: string;
  routeId: string;
  variantId: string;
  direction: RouteDirection;
  lifecycle: TripLifecycle;
  activatedAt: number;
  startedAt: number | null;
  endedAt: number | null;
  /** How location updates for this trip are produced. `null` = no live updates (GPS off/lost). */
  gpsMode: GpsSource | null;
  lastLocation: GPSLocation | null;
  /**
   * Whether `driverId` drove as the jeepney's primary driver or as an authorised substitute.
   * Set when the trip is activated and never changed, so history keeps the ORIGINAL driver.
   */
  assignmentType?: 'primary' | 'substitute';
  authorizationId?: string | null;
  /**
   * Created by the evaluation-mode sample-trip generator (simulated GPS). Only these trips are ever
   * completed or restarted automatically; trips a person starts are controlled by that driver alone.
   */
  sample?: boolean;
}

/* ------------------------------------------------------------------ */
/* Commuter features                                                    */
/* ------------------------------------------------------------------ */

/**
 * Lifecycle of a commuter's waiting signal, INDEPENDENT of the trip's lifecycle:
 * - active:    the driver sees the waiting pin.
 * - completed: the commuter pressed "Done Waiting" (normal end). The trip is NOT affected.
 * - expired:   the signal's time limit passed.
 * - closed:    the driver ended the trip (or the trip ended otherwise) while the signal was active.
 * - cancelled: replaced by a signal for another jeepney (and older records).
 */
export type WaitingSignalStatus = 'active' | 'completed' | 'cancelled' | 'expired' | 'closed';

export interface WaitingSignal {
  id: string;
  commuterId: string;
  tripId: string;
  driverId: string;
  vehicleId: string;
  routeId: string;
  direction: RouteDirection;
  coordinates: LngLat;
  accuracy: number;
  /** "device" = browser geolocation; "simulated" = evaluation-mode location (labelled everywhere). */
  locationSource?: GpsSource;
  /** Coarse area name only, e.g. "Near Pinamasagan, San Fernando". */
  areaLabel: string;
  createdAt: number;
  expiresAt: number;
  status: WaitingSignalStatus;
  closedAt: number | null;
  closedReason: string | null;
}

export interface ShareFields {
  tripDetails: boolean;
  vehicleLocation: boolean;
  myLocation: boolean;
  eta: boolean;
}

export interface TripShare {
  id: string;
  /** Unguessable token used in the share link. */
  token: string;
  commuterId: string;
  tripId: string;
  contactLabel: string;
  fields: ShareFields;
  commuterLocation: GPSLocation | null;
  createdAt: number;
  expiresAt: number;
  status: 'active' | 'stopped' | 'expired';
}

export interface TrustedContactAccess {
  id: string;
  shareId: string;
  accessedAt: number;
}

/* ------------------------------------------------------------------ */
/* Admin records                                                        */
/* ------------------------------------------------------------------ */

export interface Violation {
  id: string;
  date: string; // YYYY-MM-DD
  driverId: string | null;
  vehicleId: string | null;
  type: string;
  description: string;
  status: 'open' | 'under_review' | 'resolved';
  recordedAt: number;
}

export type AdminNotificationType = 'departure' | 'arrival' | 'status_change' | 'gps_warning' | 'account';

export interface AdminNotification {
  id: string;
  type: AdminNotificationType;
  title: string;
  message: string;
  tripId: string | null;
  createdAt: number;
  read: boolean;
}

export interface UserNotification {
  id: string;
  userId: string;
  kind: 'waiting_signal' | 'trip_update' | 'share' | 'system';
  title: string;
  body: string;
  tripId: string | null;
  waitingSignalId: string | null;
  createdAt: number;
  read: boolean;
}

export interface SystemSettings {
  waitingSignalTtlMin: number;
  waitingRateLimitSec: number;
  maxLocationAccuracyM: number;
  maxDistanceFromRouteKm: number;
  staleGpsAfterSec: number;
  gpsUnavailableAfterSec: number;
  shareLinkTtlMin: number;
  approachingWithinKm: number;
}

/** Administrator accountability record. Stored server-side only. */
export interface AuditEntry {
  id: string;
  at: number;
  actorUserId: string | null;
  actorLogin: string;
  action: string;
  target: string | null;
  details: string;
  ip: string | null;
}

/** The complete RideDar database (persisted in SQLite on the server). */
export interface AppDatabase {
  schemaVersion: number;
  seededAt: number;
  users: User[];
  cooperatives: Cooperative[];
  routes: Route[];
  vehicles: Vehicle[];
  operators: VehicleOperator[];
  drivers: Driver[];
  vehicleAssignments: VehicleAssignment[];
  driverAuthorizations: DriverAuthorization[];
  documentTypes: DocumentType[];
  driverDocuments: DriverDocument[];
  vehicleRecords: VehicleRecord[];
  trips: Trip[];
  waitingSignals: WaitingSignal[];
  shares: TripShare[];
  shareAccessLog: TrustedContactAccess[];
  violations: Violation[];
  adminNotifications: AdminNotification[];
  userNotifications: UserNotification[];
  settings: SystemSettings;
}

/** Non-secret runtime configuration the server shares with every browser. */
export interface PublicConfig {
  /**
   * Evaluation mode enables clearly labelled simulated GPS for sample jeepneys, a simulated commuter
   * location for testers who are not on the route, and the admin "refresh sample trips" tool.
   */
  evaluationMode: boolean;
}

/** Read-only view of the database (no password hashes). Shared helpers accept this type. */
export type DbView = Omit<AppDatabase, 'users'> & { users: SafeUser[] };

/**
 * What one signed-in browser receives: the database filtered to what that role may see.
 * Password hashes are never included; other commuters' records are never included.
 */
export interface Snapshot extends DbView {
  serverTime: number;
  config: PublicConfig;
  /** Admin only: count of registered commuter accounts (their personal records are not sent). */
  commuterCount?: number;
}

/** Result type for business-rule operations. */
export type Result<T> = { ok: true; value: T } | { ok: false; error: string; code?: string };
