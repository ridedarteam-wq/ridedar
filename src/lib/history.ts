/**
 * Commuter History: each record pairs the commuter's WAITING SIGNAL with the jeepney TRIP it was
 * sent to. The two have separate lifecycles and are labelled separately. Finishing a waiting
 * signal does not mean the commuter boarded, and RideDar does not record boarding.
 */
import type { DbView, Driver, Route, Trip, Vehicle, WaitingSignal } from '../types';

export type Tone = 'green' | 'blue' | 'gray' | 'orange' | 'red' | 'purple';

/** Waiting-signal status as the commuter sees it. Never "Cancelled" for a normal Done Waiting. */
export function waitingStatusLabel(s: WaitingSignal, now: number): { label: string; tone: Tone } {
  if (s.status === 'active' && s.expiresAt > now) return { label: 'Active', tone: 'green' };
  if (s.status === 'completed') return { label: 'Completed (Done waiting)', tone: 'blue' };
  if (s.status === 'expired' || s.status === 'active') return { label: 'Expired', tone: 'gray' };
  if (s.status === 'closed') return { label: 'Ended when the trip ended', tone: 'gray' };
  if (s.closedReason?.startsWith('Replaced')) return { label: 'Replaced by another signal', tone: 'gray' };
  return { label: 'Ended', tone: 'gray' }; // older records ended before "Done Waiting" existed
}

/** The jeepney trip's status, controlled by the driver only. */
export function tripStatusLabel(t: Trip | undefined): { label: string; tone: Tone } {
  if (!t) return { label: 'Not available', tone: 'gray' };
  switch (t.lifecycle) {
    case 'available':
      return { label: 'Not started (at origin)', tone: 'orange' };
    case 'in_transit':
      return { label: 'Active', tone: 'green' };
    case 'completed':
      return { label: 'Completed', tone: 'blue' };
    case 'cancelled':
      return { label: 'Ended without completion', tone: 'gray' };
  }
}

export interface HistoryItem {
  signal: WaitingSignal;
  trip: Trip | undefined;
  vehicle: Vehicle | undefined;
  /** The driver of THAT trip (fixed when the trip started), not today's assignment. */
  driver: Driver | undefined;
  route: Route | undefined;
  cooperativeName: string;
}

/** The commuter's waiting signals with their linked trips, newest first. Records are never deleted. */
export function commuterHistory(db: DbView, commuterId: string): HistoryItem[] {
  return db.waitingSignals
    .filter((w) => w.commuterId === commuterId)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((signal) => {
      const trip = db.trips.find((t) => t.id === signal.tripId);
      const route = db.routes.find((r) => r.id === signal.routeId);
      return {
        signal,
        trip,
        vehicle: db.vehicles.find((v) => v.id === signal.vehicleId),
        driver: db.drivers.find((d) => d.id === (trip?.driverId ?? signal.driverId)),
        route,
        cooperativeName: db.cooperatives.find((c) => c.id === route?.cooperativeId)?.name ?? '—',
      };
    });
}
