import type { DbView, Trip, TripDisplayStatus } from '../types';
import { dayKey, minutesBetween } from './time';
import { currentLocation, displayStatus, estimateEta, gpsFreshness, isOpenTrip, type GpsFreshness } from './trips';

export interface LegTotals {
  /** Completed one-way journeys. */
  legs: number;
  /** Valid matched outward + return pairs (same vehicle, same route, opposite directions, in order). */
  rounds: number;
  /** Trip IDs that form each counted round. */
  roundPairs: [string, string][];
  /** Completed legs that are not (yet) part of a round. */
  unpairedTripIds: string[];
}

/**
 * Counts trip legs and FULL ROUND TRIPS. Rounds are NOT legs / 2: a round is only counted when a
 * completed leg is followed by a completed leg of the opposite direction for the same vehicle and
 * route, starting at or after the first leg ended. Each leg belongs to at most one round.
 */
export function computeLegTotals(trips: Trip[]): LegTotals {
  const completed = trips
    .filter((t) => t.lifecycle === 'completed' && t.startedAt != null && t.endedAt != null)
    .sort((a, b) => (a.startedAt! - b.startedAt!));

  const byVehicleRoute = new Map<string, Trip[]>();
  for (const t of completed) {
    const key = `${t.vehicleId}::${t.routeId}`;
    const list = byVehicleRoute.get(key) ?? [];
    list.push(t);
    byVehicleRoute.set(key, list);
  }

  const roundPairs: [string, string][] = [];
  const paired = new Set<string>();
  for (const list of byVehicleRoute.values()) {
    let pending: Trip | null = null;
    for (const leg of list) {
      if (pending && leg.direction !== pending.direction && leg.startedAt! >= pending.endedAt!) {
        roundPairs.push([pending.id, leg.id]);
        paired.add(pending.id);
        paired.add(leg.id);
        pending = null;
      } else {
        pending = leg;
      }
    }
  }

  return {
    legs: completed.length,
    rounds: roundPairs.length,
    roundPairs,
    unpairedTripIds: completed.filter((t) => !paired.has(t.id)).map((t) => t.id),
  };
}

/** Totals for one driver on one local calendar day (by trip end time). */
export function driverDailyTotals(db: DbView, driverId: string, day: string): LegTotals {
  return computeLegTotals(db.trips.filter((t) => t.driverId === driverId && t.endedAt != null && dayKey(t.endedAt) === day));
}

/* ------------------------------------------------------------------ */
/* LCC Terminal arrivals                                                */
/* ------------------------------------------------------------------ */

export type ReturnTripStatus =
  | { kind: 'not_confirmed' }
  | { kind: 'activated'; tripId: string; activatedAt: number }
  | { kind: 'departed'; tripId: string; departedAt: number }
  | { kind: 'completed'; tripId: string; completedAt: number };

export interface LccArrival {
  tripId: string;
  vehicleId: string;
  driverId: string;
  driverName: string;
  assignmentType: 'primary' | 'substitute';
  plateNumber: string;
  cooperativeName: string;
  operatorName: string | null;
  /** Municipality the inbound leg came from. */
  previousOrigin: string;
  routeName: string;
  /** ACTUAL recorded arrival (driver confirmed End Trip on an inbound leg). */
  actualArrivalAt: number;
  minutesSinceArrival: number;
  lastGpsAt: number | null;
  returnTrip: ReturnTripStatus;
}

/**
 * Recorded arrivals at LCC Terminal. "Arrived N minutes ago" is a fact derived from the recorded
 * arrival time; it is deliberately kept separate from any estimated arrival or next departure.
 * A return trip is only reported once the driver has activated/started it; otherwise "Not confirmed".
 */
export function lccArrivals(db: DbView, now: number, withinMinutes = 24 * 60): LccArrival[] {
  return db.trips
    .filter(
      (t) =>
        t.direction === 'inbound' &&
        t.lifecycle === 'completed' &&
        t.endedAt != null &&
        now - t.endedAt <= withinMinutes * 60_000,
    )
    .sort((a, b) => b.endedAt! - a.endedAt!)
    .map((t) => {
      const route = db.routes.find((r) => r.id === t.routeId);
      const coop = db.cooperatives.find((c) => c.id === route?.cooperativeId);
      const driver = db.drivers.find((d) => d.id === t.driverId);
      const vehicle = db.vehicles.find((v) => v.id === t.vehicleId);
      const next = db.trips
        .filter((n) => n.vehicleId === t.vehicleId && n.direction === 'outbound' && n.activatedAt >= t.endedAt! && n.lifecycle !== 'cancelled')
        .sort((a, b) => a.activatedAt - b.activatedAt)[0];
      let returnTrip: ReturnTripStatus = { kind: 'not_confirmed' };
      if (next?.lifecycle === 'available') returnTrip = { kind: 'activated', tripId: next.id, activatedAt: next.activatedAt };
      else if (next?.lifecycle === 'in_transit') returnTrip = { kind: 'departed', tripId: next.id, departedAt: next.startedAt! };
      else if (next?.lifecycle === 'completed') returnTrip = { kind: 'completed', tripId: next.id, completedAt: next.endedAt! };
      return {
        tripId: t.id,
        vehicleId: t.vehicleId,
        driverId: t.driverId,
        driverName: driver?.fullName ?? t.driverId,
        assignmentType: t.assignmentType ?? 'primary',
        plateNumber: vehicle?.plateNumber ?? '—',
        cooperativeName: coop?.name ?? '—',
        operatorName: (vehicle?.operatorId && db.operators.find((o) => o.id === vehicle.operatorId)?.fullName) || null,
        previousOrigin: route?.municipality ?? '—',
        routeName: route?.name ?? t.routeId,
        actualArrivalAt: t.endedAt!,
        minutesSinceArrival: minutesBetween(t.endedAt!, now),
        lastGpsAt: t.lastLocation?.timestamp ?? null,
        returnTrip,
      };
    });
}

/* ------------------------------------------------------------------ */
/* Incoming jeepneys to LCC Terminal (active inbound trips)              */
/* ------------------------------------------------------------------ */

export type IncomingEta =
  | { kind: 'estimate'; minutes: number; remainingKm: number }
  | { kind: 'unavailable'; reason: 'not_departed' | 'gps_stale' | 'gps_unavailable' | 'no_gps' | 'at_terminal' };

export interface IncomingJeepney {
  tripId: string;
  vehicleId: string;
  plateNumber: string;
  /** The ACTUAL driver of this trip (a substitute when one is authorised). */
  driverId: string;
  driverName: string;
  assignmentType: 'primary' | 'substitute';
  cooperativeName: string;
  operatorName: string | null;
  originMunicipality: string;
  routeName: string;
  status: TripDisplayStatus;
  freshness: GpsFreshness;
  lastGpsAt: number | null;
  /** The position comes from the evaluation-mode simulator, not a device: never shown as "Live". */
  simulated: boolean;
  eta: IncomingEta;
}

export const ETA_UNAVAILABLE_TEXT: Record<Extract<IncomingEta, { kind: 'unavailable' }>['reason'], string> = {
  not_departed: 'Not yet departed',
  gps_stale: 'GPS update is old',
  gps_unavailable: 'GPS unavailable',
  no_gps: 'No GPS data received',
  at_terminal: 'At LCC — arrival not yet recorded',
};

/**
 * Jeepneys currently travelling TO LCC Terminal (inbound, activated or in transit).
 *
 * The ETA is an ESTIMATE and is only produced from a LIVE location fix (not stale, not lost): the
 * remaining distance along the route line divided by the route's typical speed (lib/trips.ts →
 * estimateEta). Otherwise the row says "ETA unavailable" with the reason; no time is invented.
 * Sorted by soonest estimated arrival, then trips without an estimate.
 */
export function incomingToLcc(db: DbView, now: number): IncomingJeepney[] {
  const rows = db.trips
    .filter((t) => t.direction === 'inbound' && isOpenTrip(t))
    .map((t): IncomingJeepney | null => {
      const route = db.routes.find((r) => r.id === t.routeId);
      if (!route) return null;
      const vehicle = db.vehicles.find((v) => v.id === t.vehicleId);
      const driver = db.drivers.find((d) => d.id === t.driverId);
      const operator = vehicle?.operatorId ? db.operators.find((o) => o.id === vehicle.operatorId) : undefined;
      const loc = currentLocation(t, route, now);
      const freshness = gpsFreshness(loc, now, db.settings);
      const status = displayStatus(t, route, now, db.settings);
      const est = estimateEta(t, route, now, db.settings);
      let eta: IncomingEta;
      if (t.lifecycle === 'available') eta = { kind: 'unavailable', reason: 'not_departed' };
      else if (status === 'arrived') eta = { kind: 'unavailable', reason: 'at_terminal' };
      else if (est) eta = { kind: 'estimate', minutes: est.minutes, remainingKm: est.remainingKm };
      else eta = { kind: 'unavailable', reason: freshness === 'stale' ? 'gps_stale' : freshness === 'none' ? 'no_gps' : 'gps_unavailable' };
      return {
        tripId: t.id,
        vehicleId: t.vehicleId,
        plateNumber: vehicle?.plateNumber ?? '—',
        driverId: t.driverId,
        driverName: driver?.fullName ?? t.driverId,
        assignmentType: t.assignmentType ?? 'primary',
        cooperativeName: db.cooperatives.find((c) => c.id === route.cooperativeId)?.name ?? '—',
        operatorName: operator?.fullName ?? null,
        originMunicipality: route.municipality,
        routeName: route.name,
        status,
        freshness,
        lastGpsAt: loc?.timestamp ?? null,
        simulated: loc?.source === 'simulated',
        eta,
      };
    })
    .filter((r): r is IncomingJeepney => r !== null);
  const rank = (r: IncomingJeepney) => (r.eta.kind === 'estimate' ? r.eta.minutes : r.eta.reason === 'at_terminal' ? -1 : r.eta.reason === 'not_departed' ? 1e6 : 1e5);
  return rows.sort((a, b) => rank(a) - rank(b));
}

export function returnTripLabel(r: ReturnTripStatus): string {
  switch (r.kind) {
    case 'not_confirmed':
      return 'Not confirmed';
    case 'activated':
      return 'Next trip activated, not departed';
    case 'departed':
      return 'Departed';
    case 'completed':
      return 'Return leg completed';
  }
}

/* ------------------------------------------------------------------ */
/* CSV export                                                           */
/* ------------------------------------------------------------------ */

export function toCsv(rows: (string | number | null)[][]): string {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const s = cell == null ? '' : String(cell);
          // Neutralise spreadsheet formula injection and escape quotes.
          const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
          return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
        })
        .join(','),
    )
    .join('\n');
}
