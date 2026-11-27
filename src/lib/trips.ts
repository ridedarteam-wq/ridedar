import type {
  DbView,
  GPSLocation,
  LngLat,
  Route,
  RouteDirection,
  SystemSettings,
  Trip,
  TripDisplayStatus,
} from '../types';
import { haversineKm, lineLengthKm, pointAlong, projectOntoLine } from './geo';

export const LCC_NAME = 'LCC Transport Terminal, Naga City';
const SIM_TICK_MS = 5_000;

export function isOpenTrip(trip: Trip): boolean {
  return trip.lifecycle === 'available' || trip.lifecycle === 'in_transit';
}

/** Path in direction of travel: outbound = LCC -> municipality, inbound = reversed. */
export function directedPath(route: Route, direction: RouteDirection): LngLat[] {
  const coords = route.geometry.coordinates;
  return direction === 'outbound' ? coords : [...coords].reverse();
}

export function originName(route: Route, direction: RouteDirection): string {
  return direction === 'outbound' ? LCC_NAME : route.municipality;
}

export function destinationName(route: Route, direction: RouteDirection): string {
  return direction === 'outbound' ? route.municipality : LCC_NAME;
}

/** "Naga City → San Fernando" */
export function directionShortLabel(route: Route, direction: RouteDirection): string {
  return direction === 'outbound' ? `Naga City → ${route.municipality}` : `${route.municipality} → Naga City`;
}

export function directionKindLabel(direction: RouteDirection): string {
  return direction === 'outbound' ? 'Outbound' : 'Inbound';
}

/**
 * Deterministic demo GPS position: progress is derived from start time and the route's
 * typical duration, so every open tab computes the same point without writing to storage.
 * Clearly SIMULATED — never presented as real tracking.
 */
export function simulatedLocation(trip: Trip, route: Route, now: number): GPSLocation {
  const path = directedPath(route, trip.direction);
  let progress = 0;
  if (trip.lifecycle === 'in_transit' && trip.startedAt) {
    progress = (now - trip.startedAt) / (route.typicalDurationMin * 60_000);
  }
  return {
    coordinates: pointAlong(path, progress),
    accuracy: 15,
    timestamp: Math.floor(now / SIM_TICK_MS) * SIM_TICK_MS,
    source: 'simulated',
  };
}

/** The best known position of a trip's vehicle right now (may be stale!). */
export function currentLocation(trip: Trip, route: Route, now: number): GPSLocation | null {
  if (trip.gpsMode === 'simulated' && isOpenTrip(trip)) return simulatedLocation(trip, route, now);
  return trip.lastLocation;
}

export type GpsFreshness = 'live' | 'stale' | 'unavailable' | 'none';

export function gpsFreshness(loc: GPSLocation | null, now: number, settings: SystemSettings): GpsFreshness {
  if (!loc) return 'none';
  const ageSec = (now - loc.timestamp) / 1000;
  if (ageSec >= settings.gpsUnavailableAfterSec) return 'unavailable';
  if (ageSec >= settings.staleGpsAfterSec) return 'stale';
  return 'live';
}

/** Remaining km along the route from a location to the trip's destination. */
export function remainingKm(trip: Trip, route: Route, loc: LngLat): number {
  const path = directedPath(route, trip.direction);
  const proj = projectOntoLine(loc, path);
  return Math.max(0, proj.totalKm - proj.alongKm);
}

export function displayStatus(trip: Trip, route: Route, now: number, settings: SystemSettings): TripDisplayStatus {
  if (trip.lifecycle === 'completed') return 'completed';
  if (trip.lifecycle === 'cancelled') return 'cancelled';
  const loc = currentLocation(trip, route, now);
  const fresh = gpsFreshness(loc, now, settings);
  if (trip.lifecycle === 'available') return fresh === 'unavailable' ? 'gps_unavailable' : 'available';
  if (!loc || fresh === 'unavailable' || fresh === 'none') return 'gps_unavailable';
  const remaining = remainingKm(trip, route, loc.coordinates);
  if (remaining <= 0.2) return 'arrived';
  if (remaining <= settings.approachingWithinKm) return 'approaching';
  return 'in_transit';
}

export const STATUS_LABEL: Record<TripDisplayStatus, string> = {
  available: 'Available at terminal',
  in_transit: 'In Transit',
  approaching: 'Approaching',
  arrived: 'Arrived',
  completed: 'Trip Completed',
  gps_unavailable: 'GPS Unavailable',
  cancelled: 'Cancelled',
};

/** Context-aware label: inbound "available" trips wait at the municipality, not at LCC. */
export function statusLabel(status: TripDisplayStatus, direction: RouteDirection): string {
  if (status === 'available') return direction === 'outbound' ? 'Available at terminal' : 'Available at origin';
  return STATUS_LABEL[status];
}

export interface EtaInfo {
  minutes: number;
  /** Distance remaining along the (demonstration) route line. */
  remainingKm: number;
}

/**
 * ETA to the trip destination. Returns null unless the data are reliable enough:
 * the trip must be in transit and the GPS fix must be live (not stale).
 */
export function estimateEta(trip: Trip, route: Route, now: number, settings: SystemSettings): EtaInfo | null {
  if (trip.lifecycle !== 'in_transit') return null;
  const loc = currentLocation(trip, route, now);
  if (gpsFreshness(loc, now, settings) !== 'live' || !loc) return null;
  const total = lineLengthKm(route.geometry.coordinates);
  if (total === 0) return null;
  const rem = remainingKm(trip, route, loc.coordinates);
  const kmPerMin = total / route.typicalDurationMin;
  return { minutes: Math.max(1, Math.round(rem / kmPerMin)), remainingKm: rem };
}

/** Whether `point` lies ahead of the vehicle in its direction of travel (with tolerance). */
export function isAheadOfVehicle(trip: Trip, route: Route, vehicle: LngLat, point: LngLat, toleranceKm = 0.3): boolean {
  const path = directedPath(route, trip.direction);
  const v = projectOntoLine(vehicle, path);
  const p = projectOntoLine(point, path);
  return p.alongKm + toleranceKm >= v.alongKm;
}

export function distanceAlongKm(a: LngLat, b: LngLat): number {
  return haversineKm(a, b);
}

/* ------------------------------------------------------------------ */
/* Lookups                                                              */
/* ------------------------------------------------------------------ */

export function findRoute(db: DbView, id: string | null | undefined): Route | undefined {
  return db.routes.find((r) => r.id === id);
}

export function openTripsFor(db: DbView, routeId: string, direction: RouteDirection): Trip[] {
  return db.trips.filter((t) => t.routeId === routeId && t.direction === direction && isOpenTrip(t));
}
