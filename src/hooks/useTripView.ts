import type { DbView } from '../types';
import { currentLocation, displayStatus, estimateEta, gpsFreshness } from '../lib/trips';

/** Everything a screen needs to present one trip, derived at time `now`. */
export function tripView(db: DbView, tripId: string | undefined, now: number) {
  const trip = db.trips.find((t) => t.id === tripId);
  if (!trip) return null;
  const route = db.routes.find((r) => r.id === trip.routeId);
  if (!route) return null;
  const vehicle = db.vehicles.find((v) => v.id === trip.vehicleId);
  const driver = db.drivers.find((d) => d.id === trip.driverId);
  const cooperative = db.cooperatives.find((c) => c.id === route.cooperativeId);
  const variant = route.variants.find((v) => v.id === trip.variantId);
  const location = currentLocation(trip, route, now);
  const freshness = gpsFreshness(location, now, db.settings);
  const status = displayStatus(trip, route, now, db.settings);
  const eta = estimateEta(trip, route, now, db.settings);
  return { trip, route, vehicle, driver, cooperative, variant, location, freshness, status, eta };
}

export type TripView = NonNullable<ReturnType<typeof tripView>>;
