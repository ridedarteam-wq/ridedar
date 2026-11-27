/**
 * Initial database contents (used once, when the SQLite database is first created).
 *
 * - The administrator account is provisioned from server environment variables.
 * - "Sample data" (fictional drivers, jeepneys, commuters and trips) is optional and exists so the
 *   system can be evaluated end to end; disable it with RIDEDAR_SAMPLE_DATA=false.
 *
 * - Coordinates are APPROXIMATE town-centre points for demonstration.
 * - Route lines are SCHEMATIC straight segments between those points. They are NOT verified
 *   jeepney road alignments; the UI labels them "Demonstration route line".
 * - Departure times are left empty ("Schedule to be confirmed") because no confirmed schedule
 *   was provided. Admins can record confirmed times in Routes.
 * - Chairman names are null ("Not yet recorded"); no real names are invented.
 * - People's names are fictional demo accounts. Sample jeepney operators are fictional too and
 *   are labelled "Fictional sample record".
 */
import type {
  Cooperative,
  DocumentType,
  AppDatabase,
  Driver,
  LngLat,
  Route,
  RouteStop,
  SystemSettings,
  Trip,
  User,
  Vehicle,
  VehicleOperator,
} from '../types';
import { newId } from '../lib/ids';
import { endTrip } from '../services/rules';
import { pointAlong } from '../lib/geo';
import { HOUR, MINUTE } from '../lib/time';

export const SCHEMA_VERSION = 7;

/** Sample (evaluation) accounts. Documented in the README; never shown in the interface. */
export const SAMPLE_CREDENTIALS = {
  commuter: { login: 'commuter@ridedar.demo', password: 'commuter123' },
  driver: { login: 'DRV-014', password: 'driver123' },
} as const;

export interface SeedOptions {
  hash: (password: string) => string;
  admin: { login: string; password: string };
  /** Include fictional sample drivers, jeepneys, commuters and trips. */
  sampleData: boolean;
}

const P = {
  lcc: [123.1885, 13.6195] as LngLat,
  milaor: [123.1795, 13.5965] as LngLat,
  pinamasagan: [123.1605, 13.5795] as LngLat,
  sanFernando: [123.144, 13.565] as LngLat,
  minalabac: [123.1855, 13.5705] as LngLat,
  pamplonaMid: [123.135, 13.606] as LngLat,
  pamplona: [123.082, 13.5935] as LngLat,
  pasacao: [123.042, 13.5105] as LngLat,
};

const lcc = (routeId: string): RouteStop => ({
  id: `${routeId}-lcc`,
  name: 'LCC Transport Terminal',
  locality: 'Naga City',
  coordinates: P.lcc,
});

const SCHEMATIC_NOTE =
  'Schematic demonstration line between approximate town centres. Replace with a verified GeoJSON alignment from the cooperative / LGU before production use.';

export const SEED_SETTINGS: SystemSettings = {
  waitingSignalTtlMin: 20,
  waitingRateLimitSec: 60,
  maxLocationAccuracyM: 150,
  maxDistanceFromRouteKm: 3,
  staleGpsAfterSec: 60,
  gpsUnavailableAfterSec: 300,
  shareLinkTtlMin: 120,
  approachingWithinKm: 2.5,
};

function buildRoutes(): Route[] {
  const sfStops: RouteStop[] = [
    lcc('san-fernando'),
    { id: 'sf-milaor', name: 'Milaor', locality: 'Milaor', coordinates: P.milaor },
    { id: 'sf-pinamasagan', name: 'Pinamasagan', locality: 'San Fernando', coordinates: P.pinamasagan },
    { id: 'sf-poblacion', name: 'San Fernando Poblacion', locality: 'San Fernando', coordinates: P.sanFernando },
  ];
  const minStops: RouteStop[] = [
    lcc('minalabac'),
    { id: 'min-milaor', name: 'Milaor', locality: 'Milaor', coordinates: P.milaor },
    { id: 'min-poblacion', name: 'Minalabac Poblacion', locality: 'Minalabac', coordinates: P.minalabac },
  ];
  const pamStops: RouteStop[] = [
    lcc('pamplona'),
    { id: 'pam-mid', name: 'Naga–Pamplona road (midpoint)', locality: 'Camarines Sur', coordinates: P.pamplonaMid },
    { id: 'pam-poblacion', name: 'Pamplona Poblacion', locality: 'Pamplona', coordinates: P.pamplona },
  ];
  const pasStops: RouteStop[] = [
    lcc('pasacao'),
    { id: 'pas-mid', name: 'Naga–Pamplona road (midpoint)', locality: 'Camarines Sur', coordinates: P.pamplonaMid },
    { id: 'pas-pamplona', name: 'Pamplona', locality: 'Pamplona', coordinates: P.pamplona },
    { id: 'pas-poblacion', name: 'Pasacao Poblacion', locality: 'Pasacao', coordinates: P.pasacao },
  ];

  const mk = (
    id: string,
    municipality: string,
    color: string,
    stops: RouteStop[],
    typicalDurationMin: number,
    variants: Route['variants'],
  ): Route => ({
    id,
    municipality,
    name: `${municipality} ↔ Naga City`,
    cooperativeId: `coop-${id}`,
    color,
    stops,
    geometry: { coordinates: stops.map((s) => s.coordinates), verified: false, sourceNote: SCHEMATIC_NOTE },
    variants,
    typicalDurationMin,
  });

  const empty = { outbound: [], inbound: [] };
  return [
    mk('san-fernando', 'San Fernando', '#0069D9', sfStops, 45, [
      { id: 'sf-main', routeId: 'san-fernando', name: 'San Fernando (Poblacion)', isRural: false, note: '', operatingDays: 'Daily', departures: { ...empty } },
      { id: 'sf-tukad', routeId: 'san-fernando', name: 'Tukad (Rural Service)', isRural: true, note: 'Limited rural service under the San Fernando route due to local road conditions.', operatingDays: 'Mon, Wed, Fri, Sat', departures: { ...empty } },
    ]),
    mk('minalabac', 'Minalabac', '#7C3AED', minStops, 40, [
      { id: 'min-main', routeId: 'minalabac', name: 'Minalabac (Poblacion)', isRural: false, note: '', operatingDays: 'Daily', departures: { ...empty } },
      { id: 'min-salinggogon', routeId: 'minalabac', name: 'Salinggogon (Rural Service)', isRural: true, note: 'Rural service under the Minalabac route.', operatingDays: 'Daily', departures: { ...empty } },
      { id: 'min-bagolatao', routeId: 'minalabac', name: 'Bagolatao (Rural Service)', isRural: true, note: 'Rural service under the Minalabac route; road conditions vary.', operatingDays: 'Mon, Wed, Fri, Sat, Sun', departures: { ...empty } },
    ]),
    mk('pamplona', 'Pamplona', '#059669', pamStops, 40, [
      { id: 'pam-main', routeId: 'pamplona', name: 'Pamplona (Poblacion)', isRural: false, note: '', operatingDays: 'Daily', departures: { ...empty } },
    ]),
    mk('pasacao', 'Pasacao', '#D97706', pasStops, 60, [
      { id: 'pas-main', routeId: 'pasacao', name: 'Pasacao (Poblacion)', isRural: false, note: '', operatingDays: 'Daily', departures: { ...empty } },
    ]),
  ];
}

const COOPS: Cooperative[] = [
  { id: 'coop-san-fernando', name: 'San Fernando Transport Cooperative', chairmanName: null, contactNumber: null, routeId: 'san-fernando' },
  { id: 'coop-minalabac', name: 'Minalabac Transport Cooperative', chairmanName: null, contactNumber: null, routeId: 'minalabac' },
  { id: 'coop-pamplona', name: 'Pamplona Transport Cooperative', chairmanName: null, contactNumber: null, routeId: 'pamplona' },
  { id: 'coop-pasacao', name: 'Pasacao Coastal Transport Cooperative', chairmanName: null, contactNumber: null, routeId: 'pasacao' },
];

/**
 * FICTIONAL sample operators (registered owners) for the sample jeepneys. Separate records from the
 * cooperatives, the drivers and the chairmen. Replace them with the terminal's verified records.
 */
export const SAMPLE_OPERATORS: (Omit<VehicleOperator, 'createdAt'> & { vehicles: string[] })[] = [
  { id: 'OPR-001', fullName: 'Teodoro Belmonte', registrationRef: 'DEMO-OPR-001', contactNumber: '', email: null, cooperativeId: 'coop-san-fernando', status: 'active', note: 'Fictional sample record.', vehicles: ['J-014', 'J-016'] },
  { id: 'OPR-002', fullName: 'Rosalinda Ocampo', registrationRef: 'DEMO-OPR-002', contactNumber: '', email: null, cooperativeId: 'coop-san-fernando', status: 'active', note: 'Fictional sample record.', vehicles: ['J-015'] },
  { id: 'OPR-003', fullName: 'Ernesto Villafuerte', registrationRef: 'DEMO-OPR-003', contactNumber: '', email: null, cooperativeId: 'coop-minalabac', status: 'active', note: 'Fictional sample record.', vehicles: ['J-021', 'J-022', 'J-023'] },
  { id: 'OPR-004', fullName: 'Corazon Dimaano', registrationRef: 'DEMO-OPR-004', contactNumber: '', email: null, cooperativeId: 'coop-pamplona', status: 'active', note: 'Fictional sample record.', vehicles: ['J-008'] },
  { id: 'OPR-005', fullName: 'Wilfredo Sarmiento', registrationRef: 'DEMO-OPR-005', contactNumber: '', email: null, cooperativeId: 'coop-pasacao', status: 'active', note: 'Fictional sample record.', vehicles: ['J-017', 'J-018'] },
];

/** Operator ID of a sample jeepney (fictional), or null. */
export const sampleOperatorFor = (vehicleId: string) => SAMPLE_OPERATORS.find((o) => o.vehicles.includes(vehicleId))?.id ?? null;

/** A fictional relief driver with no permanent jeepney, for demonstrating substitute authorisations. */
export const SAMPLE_RELIEF_DRIVER = { id: 'DRV-060', name: 'Noel Rivera', cooperativeId: 'coop-san-fernando' } as const;

const DRIVER_ROSTER: { id: string; name: string; vehicle: string; route: string; variant: string; plate: string }[] = [
  { id: 'DRV-014', name: 'Joelan Simp Dalangin', vehicle: 'J-014', route: 'san-fernando', variant: 'sf-main', plate: 'DEMO-014' },
  { id: 'DRV-016', name: 'Ramon Villanueva', vehicle: 'J-016', route: 'san-fernando', variant: 'sf-main', plate: 'DEMO-016' },
  { id: 'DRV-015', name: 'Arnel Reyes', vehicle: 'J-015', route: 'san-fernando', variant: 'sf-tukad', plate: 'DEMO-015' },
  { id: 'DRV-021', name: 'Marinel Apa', vehicle: 'J-021', route: 'minalabac', variant: 'min-main', plate: 'DEMO-021' },
  { id: 'DRV-022', name: 'Liza Navarro', vehicle: 'J-022', route: 'minalabac', variant: 'min-salinggogon', plate: 'DEMO-022' },
  { id: 'DRV-023', name: 'Dennis Abad', vehicle: 'J-023', route: 'minalabac', variant: 'min-bagolatao', plate: 'DEMO-023' },
  { id: 'DRV-008', name: 'Rodel Bautista', vehicle: 'J-008', route: 'pamplona', variant: 'pam-main', plate: 'DEMO-008' },
  { id: 'DRV-017', name: 'Francheska Guadalupe', vehicle: 'J-017', route: 'pasacao', variant: 'pas-main', plate: 'DEMO-017' },
  { id: 'DRV-018', name: 'Carlo Mendoza', vehicle: 'J-018', route: 'pasacao', variant: 'pas-main', plate: 'DEMO-018' },
];

export function createSeedDatabase(now: number, opts: SeedOptions): AppDatabase {
  const routes = buildRoutes();
  const routeById = (id: string) => routes.find((r) => r.id === id)!;
  const { hash } = opts;

  const users: User[] = [
    { id: 'U-ADMIN', role: 'admin', login: opts.admin.login, fullName: 'LCC Terminal Administrator', passwordHash: hash(opts.admin.password), createdAt: now, accountStatus: 'active' },
  ];
  const base: AppDatabase = {
    schemaVersion: SCHEMA_VERSION,
    seededAt: now,
    users,
    cooperatives: COOPS.map((c) => ({ ...c })),
    routes,
    vehicles: [],
    operators: [],
    drivers: [],
    vehicleAssignments: [],
    driverAuthorizations: [],
    documentTypes: defaultDocumentTypes(),
    driverDocuments: [],
    vehicleRecords: [],
    trips: [],
    waitingSignals: [],
    shares: [],
    shareAccessLog: [],
    violations: [],
    adminNotifications: [],
    userNotifications: [],
    settings: { ...SEED_SETTINGS },
  };
  if (!opts.sampleData) return base;

  users.push(
    { id: 'U-COM-1', role: 'commuter', login: SAMPLE_CREDENTIALS.commuter.login, fullName: 'Juan Dela Cruz', phone: '09170000000', passwordHash: hash(SAMPLE_CREDENTIALS.commuter.password), createdAt: now - 30 * 24 * HOUR, accountStatus: 'active' },
    { id: 'U-COM-2', role: 'commuter', login: 'maria@ridedar.demo', fullName: 'Maria Santos', passwordHash: hash(SAMPLE_CREDENTIALS.commuter.password), createdAt: now - 20 * 24 * HOUR, accountStatus: 'active' },
  );

  const vehicles: Vehicle[] = [];
  const drivers: Driver[] = [];
  const dateIn = (days: number) => new Date(now + days * 24 * HOUR).toISOString().slice(0, 10);
  // Fictional licence expiries: mostly valid, one expiring soon (DRV-016), one expired (DRV-022).
  const expiryDays: Record<string, number> = { 'DRV-016': 25, 'DRV-022': -12 };
  for (const [i, d] of DRIVER_ROSTER.entries()) {
    const userId = `U-${d.id}`;
    users.push({ id: userId, role: 'driver', login: d.id, fullName: d.name, passwordHash: hash(SAMPLE_CREDENTIALS.driver.password), createdAt: now - 60 * 24 * HOUR, accountStatus: 'active' });
    vehicles.push({ id: d.vehicle, plateNumber: d.plate, cooperativeId: `coop-${d.route}`, routeId: d.route, variantId: d.variant, status: 'active', operatorId: sampleOperatorFor(d.vehicle) });
    drivers.push({
      id: d.id,
      userId,
      fullName: d.name,
      licenseNumber: `DEMO-LIC-${d.id.slice(4)}`,
      contactNumber: '',
      email: null,
      licenseExpiry: dateIn(expiryDays[d.id] ?? 400 + i * 90),
      restrictionCodes: '',
      cooperativeId: `coop-${d.route}`,
      vehicleId: d.vehicle,
      routeId: d.route,
      dutyStatus: 'off_duty',
      createdAt: now - 60 * 24 * HOUR,
    });
  }

  // Relief driver: no permanent jeepney; the administrator can authorise them as a substitute.
  {
    const r = SAMPLE_RELIEF_DRIVER;
    users.push({ id: `U-${r.id}`, role: 'driver', login: r.id, fullName: r.name, passwordHash: hash(SAMPLE_CREDENTIALS.driver.password), createdAt: now - 45 * 24 * HOUR, accountStatus: 'active' });
    drivers.push({
      id: r.id, userId: `U-${r.id}`, fullName: r.name, licenseNumber: `DEMO-LIC-${r.id.slice(4)}`, contactNumber: '', email: null,
      licenseExpiry: dateIn(500), restrictionCodes: '', cooperativeId: r.cooperativeId, vehicleId: null, routeId: null, dutyStatus: 'off_duty', createdAt: now - 45 * 24 * HOUR,
    });
  }

  const trips: Trip[] = [];
  const completed = (id: string, driverId: string, vehicleId: string, routeId: string, variantId: string, direction: 'outbound' | 'inbound', startAgo: number, endAgo: number): Trip => {
    const route = routeById(routeId);
    const end = route.stops[direction === 'outbound' ? route.stops.length - 1 : 0].coordinates;
    return {
      id, vehicleId, driverId, routeId, variantId, direction, lifecycle: 'completed',
      activatedAt: now - startAgo - 5 * MINUTE, startedAt: now - startAgo, endedAt: now - endAgo,
      gpsMode: null, lastLocation: { coordinates: end, accuracy: 15, timestamp: now - endAgo, source: 'simulated' },
    };
  };

  // History (earlier today / yesterday) — demonstrates legs vs. matched rounds.
  trips.push(
    completed('TRP-1001', 'DRV-014', 'J-014', 'san-fernando', 'sf-main', 'outbound', 4 * HOUR, 3 * HOUR + 15 * MINUTE),
    completed('TRP-1002', 'DRV-014', 'J-014', 'san-fernando', 'sf-main', 'inbound', 3 * HOUR, 2 * HOUR + 15 * MINUTE),
    completed('TRP-1003', 'DRV-021', 'J-021', 'minalabac', 'min-main', 'outbound', 3.5 * HOUR, 2 * HOUR + 50 * MINUTE),
    completed('TRP-1004', 'DRV-021', 'J-021', 'minalabac', 'min-main', 'inbound', 2 * HOUR, 1 * HOUR + 20 * MINUTE),
    completed('TRP-1005', 'DRV-008', 'J-008', 'pamplona', 'pam-main', 'outbound', 3 * HOUR, 2 * HOUR + 20 * MINUTE),
    completed('TRP-0990', 'DRV-017', 'J-017', 'pasacao', 'pas-main', 'outbound', 26 * HOUR, 25 * HOUR),
    completed('TRP-0991', 'DRV-017', 'J-017', 'pasacao', 'pas-main', 'inbound', 24.5 * HOUR, 23.5 * HOUR),
    // J-022 arrived at LCC 12 minutes ago; no return trip confirmed.
    completed('TRP-1006', 'DRV-022', 'J-022', 'minalabac', 'min-salinggogon', 'inbound', 50 * MINUTE, 12 * MINUTE),
  );

  trips.push(...sampleOpenTrips(routes, now, (n) => `TRP-${2000 + n}`));
  for (const d of drivers) {
    if (trips.some((t) => t.driverId === d.id && (t.lifecycle === 'available' || t.lifecycle === 'in_transit'))) d.dutyStatus = 'on_duty';
  }
  drivers.find((d) => d.id === 'DRV-022')!.dutyStatus = 'on_duty';

  const sfRoute = routeById('san-fernando');
  return {
    ...base,
    users,
    vehicles,
    drivers,
    operators: SAMPLE_OPERATORS.map(({ vehicles: _v, ...o }) => (void _v, { ...o, createdAt: now - 90 * 24 * HOUR })),
    vehicleAssignments: drivers.filter((d) => d.vehicleId).map((d) => ({ id: `ASG-${d.id.slice(4)}`, driverId: d.id, vehicleId: d.vehicleId!, startedAt: d.createdAt, endedAt: null })),
    trips,
    waitingSignals: [sampleWaitingSignal('WS-SEED1', 'TRP-2001', now)],
    violations: [
      { id: 'VIO-001', date: new Date(now - 3 * 24 * HOUR).toISOString().slice(0, 10), driverId: 'DRV-016', vehicleId: 'J-016', type: 'Route deviation', description: 'Sample record: unit reported off the assigned corridor near Milaor.', status: 'under_review', recordedAt: now - 3 * 24 * HOUR },
      { id: 'VIO-002', date: new Date(now - 8 * 24 * HOUR).toISOString().slice(0, 10), driverId: 'DRV-008', vehicleId: 'J-008', type: 'Expired vehicle document', description: 'Sample record: registration sticker expired; renewed after notice.', status: 'resolved', recordedAt: now - 8 * 24 * HOUR },
    ],
    adminNotifications: [
      { id: 'AN-1', type: 'arrival', title: 'J-022 arrived at LCC Terminal', message: 'Inbound from Minalabac (Salinggogon service). Arrival recorded by driver.', tripId: 'TRP-1006', createdAt: now - 12 * MINUTE, read: false },
      { id: 'AN-2', type: 'departure', title: 'J-014 departed LCC Terminal', message: 'Outbound to San Fernando.', tripId: 'TRP-2001', createdAt: now - 8 * MINUTE, read: false },
      { id: 'AN-3', type: 'gps_warning', title: 'J-023 GPS signal lost', message: 'No location update received for more than 5 minutes on the Minalabac inbound trip.', tripId: 'TRP-2004', createdAt: now - 4 * MINUTE, read: false },
    ],
    userNotifications: [
      sampleDriverAlert('UN-1', 'TRP-2001', 'WS-SEED1', now),
      { id: 'UN-2', userId: 'U-COM-1', kind: 'system', title: 'Welcome to RideDar', body: `Select a route and travel direction to see active jeepneys on the ${sfRoute.name} corridor and others.`, tripId: null, waitingSignalId: null, createdAt: now - 2 * HOUR, read: true },
    ],
  };
}

/**
 * Document types the terminal may keep on file. None is marked "required" by default: requirements
 * must follow the terminal's / cooperatives' verified policy and are set in Admin → Settings.
 */
export function defaultDocumentTypes(): DocumentType[] {
  return [
    { id: 'DT-LICENSE', name: 'Driver’s license', required: false, hasExpiry: true, active: true },
    { id: 'DT-ID', name: 'Government-issued ID', required: false, hasExpiry: false, active: true },
    { id: 'DT-OTHER', name: 'Other terminal or cooperative document', required: false, hasExpiry: false, active: true },
  ];
}

/* ------------------------------------------------------------------ */
/* Sample live trips (evaluation mode)                                  */
/* ------------------------------------------------------------------ */

/** Vehicles whose sample trips move by clearly labelled simulated GPS. */
export const SAMPLE_LIVE_VEHICLES = ['J-014', 'J-016', 'J-021', 'J-023', 'J-017'] as const;

function sampleOpenTrips(routes: Route[], now: number, idFor: (n: number) => string): Trip[] {
  const live = (n: number, driverId: string, vehicleId: string, routeId: string, variantId: string, direction: 'outbound' | 'inbound', startAgo: number | null): Trip => ({
    id: idFor(n), vehicleId, driverId, routeId, variantId, direction,
    lifecycle: startAgo == null ? 'available' : 'in_transit',
    activatedAt: now - (startAgo ?? 0) - 5 * MINUTE,
    startedAt: startAgo == null ? null : now - startAgo,
    endedAt: null, gpsMode: 'simulated', lastLocation: null, sample: true,
  });
  // J-023: GPS lost 9 minutes ago — must be shown as GPS Unavailable, never as live.
  const minPath = [...routes.find((r) => r.id === 'minalabac')!.geometry.coordinates].reverse();
  return [
    live(1, 'DRV-014', 'J-014', 'san-fernando', 'sf-main', 'outbound', 8 * MINUTE),
    live(2, 'DRV-016', 'J-016', 'san-fernando', 'sf-main', 'inbound', 20 * MINUTE),
    live(3, 'DRV-021', 'J-021', 'minalabac', 'min-main', 'outbound', null),
    {
      id: idFor(4), vehicleId: 'J-023', driverId: 'DRV-023', routeId: 'minalabac', variantId: 'min-bagolatao', direction: 'inbound',
      lifecycle: 'in_transit', activatedAt: now - 30 * MINUTE, startedAt: now - 25 * MINUTE, endedAt: null, gpsMode: null, sample: true,
      lastLocation: { coordinates: pointAlong(minPath, 0.4), accuracy: 30, timestamp: now - 9 * MINUTE, source: 'simulated' },
    },
    live(5, 'DRV-017', 'J-017', 'pasacao', 'pas-main', 'inbound', 55 * MINUTE),
  ];
}

function sampleWaitingSignal(id: string, tripId: string, now: number): AppDatabase['waitingSignals'][number] {
  return {
    id, commuterId: 'U-COM-2', tripId, driverId: 'DRV-014', vehicleId: 'J-014',
    routeId: 'san-fernando', direction: 'outbound', coordinates: [P.milaor[0] - 0.001, P.milaor[1] - 0.0015], accuracy: 25,
    locationSource: 'simulated', areaLabel: 'Near Milaor', createdAt: now - 3 * MINUTE, expiresAt: now + 17 * MINUTE, status: 'active', closedAt: null, closedReason: null,
  };
}

function sampleDriverAlert(id: string, tripId: string, signalId: string, now: number): AppDatabase['userNotifications'][number] {
  return {
    id, userId: 'U-DRV-014', kind: 'waiting_signal', title: 'Commuter Waiting Nearby',
    body: 'A commuter has sent a waiting signal along your route. Area: Near Milaor.',
    tripId, waitingSignalId: signalId, createdAt: now - 3 * MINUTE, read: false,
  };
}

/**
 * Evaluation mode: restarts the sample jeepneys' simulated trips from "now" so the system always has
 * live sample activity, without touching registered accounts or recorded history.
 *
 * - 'all'     (admin tool): restart every sample trip.
 * - 'stale'   (background): restart only sample trips that have been running far longer than the
 *             route's typical duration (they would otherwise sit at the destination forever).
 * - 'startup' (server start): 'stale' plus sample jeepneys that have no open trip.
 *
 * Only trips created here (`sample: true`) are touched, never while a commuter is waiting for them.
 * A finished sample trip is COMPLETED (as the driver's End Trip would); only the administrator's
 * explicit restart tool ('all') stops sample trips early.
 * Returns the number of trips created.
 */
export function refreshSampleTrips(db: AppDatabase, now: number, mode: 'all' | 'stale' | 'startup'): number {
  if (db.routes.length < 4) return 0;
  const templates = sampleOpenTrips(db.routes, now, () => newId('TRP'));
  const created: Trip[] = [];
  for (const tpl of templates) {
    const vehicle = db.vehicles.find((v) => v.id === tpl.vehicleId);
    const driver = db.drivers.find((d) => d.id === tpl.driverId);
    const user = driver && db.users.find((u) => u.id === driver.userId);
    // Only while the sample assignment is intact and active.
    if (!vehicle || vehicle.status !== 'active' || !driver || driver.vehicleId !== tpl.vehicleId || user?.accountStatus !== 'active') continue;
    // Never replace (or simulate) a unit that a substitute driver is currently authorised to drive.
    if ((db.driverAuthorizations ?? []).some((a) => a.vehicleId === tpl.vehicleId && a.revokedAt === null && a.startsAt <= now && a.endsAt > now)) continue;
    const route = db.routes.find((r) => r.id === tpl.routeId)!;
    const open = db.trips.find((t) => t.vehicleId === tpl.vehicleId && (t.lifecycle === 'available' || t.lifecycle === 'in_transit'));
    // A trip a PERSON started (signed in as the driver) is controlled by that driver alone.
    if (open && !open.sample) continue;
    const stale = open?.startedAt != null && now - open.startedAt > (route.typicalDurationMin + 3) * MINUTE;
    // Never end a sample trip while a commuter is waiting for it: their signal is theirs to finish.
    const someoneWaiting = !!open && db.waitingSignals.some((w) => w.tripId === open.id && w.status === 'active' && w.expiresAt > now);
    const shouldReplace = mode === 'all' || (stale && !someoneWaiting) || (mode === 'startup' && !open);
    if (!shouldReplace) continue;
    if (open) {
      if (mode !== 'all' && open.lifecycle === 'in_transit') {
        // The simulated jeepney reached its destination: complete it exactly like the driver's
        // End Trip (status Completed, end time, LCC arrival for inbound). Never "cancelled".
        endTrip(db, open.driverId, open.id, now);
      } else {
        // Administrator's explicit "Restart sample trips" tool (evaluation only).
        open.lifecycle = 'cancelled';
        open.endedAt = now;
        open.gpsMode = null;
        for (const w of db.waitingSignals) {
          if (w.tripId === open.id && w.status === 'active') {
            w.status = 'closed';
            w.closedAt = now;
            w.closedReason = 'Sample trip restarted by the administrator';
          }
        }
        for (const sh of db.shares) if (sh.tripId === open.id && sh.status === 'active') sh.status = 'expired';
      }
    }
    db.trips.push(tpl);
    driver.dutyStatus = 'on_duty';
    created.push(tpl);
  }
  const j014 = created.find((t) => t.vehicleId === 'J-014');
  if (j014 && db.users.some((u) => u.id === 'U-COM-2')) {
    const sig = sampleWaitingSignal(newId('WS'), j014.id, now);
    db.waitingSignals.push(sig);
    db.userNotifications.unshift(sampleDriverAlert(newId('UN'), j014.id, sig.id, now));
  }
  return created.length;
}
