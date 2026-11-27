import type { DbView, GPSLocation } from '../types';
import { pointAlong, projectOntoLine } from '../lib/geo';
import { currentLocation, directedPath } from '../lib/trips';

/**
 * DEMO ONLY: a plausible commuter position on the route AHEAD of the selected jeepney, used when the
 * tester is not physically in Camarines Sur or denies location permission. Always labelled
 * "simulated" in the UI and never used outside Demo Mode.
 */
export function demoCommuterLocation(db: DbView, tripId: string, now: number): GPSLocation | null {
  const trip = db.trips.find((t) => t.id === tripId);
  const route = trip && db.routes.find((r) => r.id === trip.routeId);
  if (!trip || !route) return null;
  const path = directedPath(route, trip.direction);
  const vehicle = currentLocation(trip, route, now);
  const proj = vehicle ? projectOntoLine(vehicle.coordinates, path) : { alongKm: 0, totalKm: 1 };
  const fraction = Math.min(0.95, (proj.alongKm + (proj.totalKm - proj.alongKm) * 0.55) / proj.totalKm);
  const p = pointAlong(path, fraction);
  return { coordinates: [p[0] + 0.0004, p[1] - 0.0003], accuracy: 25, timestamp: now, source: 'simulated' };
}
