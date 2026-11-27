import type { MapLineSpec, MapMarkerSpec } from './MapView';
import type { DbView, Route, Trip, WaitingSignal } from '../../types';
import { clusterPoints } from '../../lib/geo';
import { timeAgo, formatTime } from '../../lib/time';
import { currentLocation, directionShortLabel, displayStatus, gpsFreshness, statusLabel } from '../../lib/trips';

export function routeLine(route: Route): MapLineSpec {
  return { id: `line-${route.id}`, coordinates: route.geometry.coordinates, color: route.color, verified: route.geometry.verified };
}

export function stopMarkers(route: Route): MapMarkerSpec[] {
  return route.stops.map((s, i) =>
    i === 0
      ? { id: 'terminal-lcc', kind: 'terminal' as const, coordinates: s.coordinates, label: 'LCC', title: 'LCC Transport Terminal, Naga City', lines: ['Approximate location'] }
      : { id: `stop-${s.id}`, kind: 'stop' as const, coordinates: s.coordinates, title: s.name, lines: [s.locality, 'Approximate location'] },
  );
}

export function jeepneyMarker(
  db: DbView,
  trip: Trip,
  now: number,
  opts: { variant?: 'self' | 'selected'; onClick?: () => void } = {},
): MapMarkerSpec | null {
  const route = db.routes.find((r) => r.id === trip.routeId);
  if (!route) return null;
  const loc = currentLocation(trip, route, now);
  if (!loc) return null;
  const fresh = gpsFreshness(loc, now, db.settings);
  const status = displayStatus(trip, route, now, db.settings);
  const stale = fresh === 'stale' || fresh === 'unavailable';
  return {
    id: `jeep-${trip.id}`,
    kind: 'jeepney',
    coordinates: loc.coordinates,
    label: trip.vehicleId,
    title: `${trip.vehicleId} · ${directionShortLabel(route, trip.direction)}`,
    lines: [
      statusLabel(status, trip.direction),
      `${stale ? 'LAST KNOWN position' : loc.source === 'simulated' ? 'Simulated GPS (evaluation)' : 'Device GPS'} · ${timeAgo(loc.timestamp, now)}`,
    ],
    variant: stale ? 'stale' : opts.variant,
    onClick: opts.onClick,
  };
}

/**
 * Groups nearby waiting signals (within 150 m) into one pin showing the number of waiting commuters.
 * Returns the signal ids behind each pin so a notification can focus the right one.
 */
export function waitingClusters(signals: WaitingSignal[], now: number, extraLine?: (center: WaitingSignal['coordinates']) => string | null): { marker: MapMarkerSpec; ids: string[] }[] {
  return clusterPoints(signals, 0.15).map((c) => {
    const newest = Math.max(...c.items.map((s) => s.createdAt));
    const ids = c.items.map((s) => s.id).sort();
    const extra = extraLine?.(c.center);
    return {
      ids,
      marker: {
        id: `wait-${ids[0]}`,
        kind: 'waiting' as const,
        coordinates: c.center,
        label: String(c.items.length),
        title: `${c.items.length} commuter${c.items.length > 1 ? 's' : ''} waiting`,
        lines: [c.items[0].areaLabel, `Signal sent ${formatTime(newest)} (${timeAgo(newest, now)})`, ...(extra ? [extra] : [])],
      },
    };
  });
}
