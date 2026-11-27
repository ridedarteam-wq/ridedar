/**
 * Helpers for administrative driver / jeepney records (no React, easy to test).
 */
import type { Cooperative, DbView, Driver, DriverDocument, Trip, Vehicle, VehicleAssignment, VehicleOperator } from '../types';
import { computeLegTotals } from './reports';

export type Tone = 'green' | 'orange' | 'red' | 'gray' | 'blue';

const DAY = 24 * 3600_000;
const dateValue = (ymd: string) => new Date(`${ymd}T23:59:59`).getTime();

/** Derived from the recorded expiration date; nothing is assumed when no date is recorded. */
export function licenseStatus(expiry: string | null | undefined, now: number): { tone: Tone; label: string } {
  if (!expiry) return { tone: 'gray', label: 'Not recorded' };
  const days = Math.ceil((dateValue(expiry) - now) / DAY);
  if (days < 0) return { tone: 'red', label: `Expired ${-days} day${days === -1 ? '' : 's'} ago` };
  if (days <= 60) return { tone: 'orange', label: `Expires in ${days} day${days === 1 ? '' : 's'}` };
  return { tone: 'green', label: 'Valid' };
}

export function documentExpiry(doc: DriverDocument, now: number): { tone: Tone; label: string } | null {
  if (!doc.expiresOn) return null;
  return licenseStatus(doc.expiresOn, now);
}

export const DOC_STATUS: Record<DriverDocument['status'], { tone: Tone; label: string }> = {
  pending: { tone: 'orange', label: 'Pending review' },
  verified: { tone: 'green', label: 'Verified' },
  rejected: { tone: 'red', label: 'Rejected' },
};

export const notRecorded = (v: string | null | undefined) => (v && v.trim() && v !== '—' ? v : null);

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** Trip statistics for a set of trips (completed legs, matched full rounds, activity). */
export function tripStats(trips: Trip[]) {
  const completed = trips.filter((t) => t.lifecycle === 'completed' && t.endedAt);
  const totals = computeLegTotals(completed);
  const lastActive = trips.reduce((m, t) => Math.max(m, t.endedAt ?? t.startedAt ?? t.activatedAt), 0);
  return {
    legs: totals.legs,
    rounds: totals.rounds,
    roundPairs: totals.roundPairs,
    total: trips.filter((t) => t.lifecycle !== 'cancelled').length,
    lastActive: lastActive || null,
    recent: [...trips].filter((t) => t.lifecycle !== 'cancelled').sort((a, b) => (b.startedAt ?? b.activatedAt) - (a.startedAt ?? a.activatedAt)).slice(0, 8),
  };
}

export function currentAssignment(db: Pick<DbView, 'vehicleAssignments'>, driverId: string): VehicleAssignment | undefined {
  return db.vehicleAssignments.find((a) => a.driverId === driverId && a.endedAt === null);
}

export function vehicleDriver(db: Pick<DbView, 'drivers'>, vehicle: Vehicle): Driver | undefined {
  return db.drivers.find((d) => d.vehicleId === vehicle.id);
}

/* ------------------------------------------------------------------ */
/* Record search (administrators)                                       */
/* ------------------------------------------------------------------ */

export interface RecordSearchResults {
  drivers: Driver[];
  vehicles: Vehicle[];
  operators: VehicleOperator[];
  cooperatives: Cooperative[];
}

const norm = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/[\s-]+/g, '');

/**
 * Finds drivers, jeepneys, operators and cooperatives by driver name/ID, plate number, unit number,
 * operator name/reference or cooperative name. Matching ignores case, spaces and dashes
 * ("abc1234" finds "ABC-1234"). Results link through IDs, never through copied names.
 */
export function searchRecords(db: Pick<DbView, 'drivers' | 'vehicles' | 'operators' | 'cooperatives'>, query: string): RecordSearchResults {
  const q = norm(query);
  if (q.length < 2) return { drivers: [], vehicles: [], operators: [], cooperatives: [] };
  const has = (...fields: (string | null | undefined)[]) => fields.some((f) => norm(f).includes(q));
  return {
    drivers: db.drivers.filter((d) => has(d.fullName, d.id)),
    vehicles: db.vehicles.filter((v) => has(v.id, v.plateNumber)),
    operators: (db.operators ?? []).filter((o) => has(o.fullName, o.registrationRef, o.id)),
    cooperatives: db.cooperatives.filter((c) => has(c.name)),
  };
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

/** Reads a File as base64 (without the data: prefix). */
export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}
