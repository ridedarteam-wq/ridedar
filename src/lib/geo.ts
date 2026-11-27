import type { LngLat, RouteStop } from '../types';

const EARTH_RADIUS_KM = 6371;
const toRad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance in km between two [lng, lat] points. */
export function haversineKm(a: LngLat, b: LngLat): number {
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function lineLengthKm(coords: LngLat[]): number {
  let total = 0;
  for (let i = 1; i < coords.length; i++) total += haversineKm(coords[i - 1], coords[i]);
  return total;
}

/** Point located `fraction` (0..1) of the way along a polyline. */
export function pointAlong(coords: LngLat[], fraction: number): LngLat {
  if (coords.length === 0) throw new Error('Empty line');
  if (coords.length === 1) return coords[0];
  const f = Math.min(1, Math.max(0, fraction));
  const target = lineLengthKm(coords) * f;
  let walked = 0;
  for (let i = 1; i < coords.length; i++) {
    const seg = haversineKm(coords[i - 1], coords[i]);
    if (walked + seg >= target) {
      const t = seg === 0 ? 0 : (target - walked) / seg;
      return [
        coords[i - 1][0] + (coords[i][0] - coords[i - 1][0]) * t,
        coords[i - 1][1] + (coords[i][1] - coords[i - 1][1]) * t,
      ];
    }
    walked += seg;
  }
  return coords[coords.length - 1];
}

export interface LineProjection {
  /** Perpendicular distance from the point to the line, km. */
  offsetKm: number;
  /** Distance along the line (from its first coordinate) to the projected point, km. */
  alongKm: number;
  totalKm: number;
}

/**
 * Projects a point onto a polyline using a local equirectangular approximation
 * (accurate enough at municipal scale, ~tens of km).
 */
export function projectOntoLine(point: LngLat, coords: LngLat[]): LineProjection {
  const totalKm = lineLengthKm(coords);
  if (coords.length < 2) {
    return { offsetKm: coords.length ? haversineKm(point, coords[0]) : Infinity, alongKm: 0, totalKm };
  }
  const kx = 111.32 * Math.cos(toRad(point[1]));
  const ky = 110.574;
  let best = { offsetKm: Infinity, alongKm: 0 };
  let walked = 0;
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1];
    const b = coords[i];
    const ax = a[0] * kx, ay = a[1] * ky;
    const bx = b[0] * kx, by = b[1] * ky;
    const px = point[0] * kx, py = point[1] * ky;
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
    const cx = ax + dx * t, cy = ay + dy * t;
    const offset = Math.hypot(px - cx, py - cy);
    const segKm = haversineKm(a, b);
    if (offset < best.offsetKm) best = { offsetKm: offset, alongKm: walked + segKm * t };
    walked += segKm;
  }
  return { ...best, totalKm };
}

export function nearestStop(point: LngLat, stops: RouteStop[]): { stop: RouteStop; distanceKm: number } | null {
  let best: { stop: RouteStop; distanceKm: number } | null = null;
  for (const stop of stops) {
    const d = haversineKm(point, stop.coordinates);
    if (!best || d < best.distanceKm) best = { stop, distanceKm: d };
  }
  return best;
}

/** Coarse, privacy-preserving area label such as "Near Pinamasagan, San Fernando". */
export function areaLabelFor(point: LngLat, stops: RouteStop[]): string {
  const near = nearestStop(point, stops);
  if (!near) return 'Along the route';
  const { stop } = near;
  if (stop.name.includes(stop.locality)) return `Near ${stop.name}`;
  return `Near ${stop.name}, ${stop.locality}`;
}

export function formatDistance(km: number): string {
  if (km < 1) return `${Math.round(km * 1000)} m`;
  return `${km.toFixed(km < 10 ? 1 : 0)} km`;
}

/** Groups points that are within `radiusKm` of a group's first point. */
export function clusterPoints<T extends { coordinates: LngLat }>(items: T[], radiusKm: number): { center: LngLat; items: T[] }[] {
  const clusters: { center: LngLat; items: T[] }[] = [];
  for (const item of items) {
    const found = clusters.find((c) => haversineKm(c.center, item.coordinates) <= radiusKm);
    if (found) found.items.push(item);
    else clusters.push({ center: item.coordinates, items: [item] });
  }
  return clusters;
}
