/**
 * Upgrades a stored database to the current schema IN PLACE (records are kept, never re-seeded).
 */
import type { AppDatabase } from '../types';
import { defaultDocumentTypes, SAMPLE_LIVE_VEHICLES, SAMPLE_OPERATORS, SCHEMA_VERSION } from './seed';

export function migrateDatabase(db: AppDatabase, fromVersion: number): AppDatabase {
  if (fromVersion < 5) {
    // v5: no seat/capacity data in RideDar; driver records gain licence/contact details,
    // jeepney assignment history and configurable private documents.
    for (const v of db.vehicles) delete (v as unknown as Record<string, unknown>).capacity;
    for (const d of db.drivers) {
      if (d.licenseNumber === '—') d.licenseNumber = '';
      if (d.contactNumber === '—') d.contactNumber = '';
      d.email ??= null;
      d.licenseExpiry ??= null;
      d.restrictionCodes ??= '';
    }
    db.vehicleAssignments = (db.vehicleAssignments ?? []).length
      ? db.vehicleAssignments
      : db.drivers.filter((d) => d.vehicleId).map((d) => ({ id: `ASG-${d.id.replace(/\W/g, '')}`, driverId: d.id, vehicleId: d.vehicleId!, startedAt: d.createdAt, endedAt: null }));
    db.documentTypes = (db.documentTypes ?? []).length ? db.documentTypes : defaultDocumentTypes();
    db.driverDocuments ??= [];
  }
  if (fromVersion < 6) {
    // v6: registered jeepney operators, substitute-driver authorisations and vehicle supporting
    // records, each a separate collection linked by ID.
    db.operators ??= [];
    db.driverAuthorizations ??= [];
    db.vehicleRecords ??= [];
    for (const v of db.vehicles) v.operatorId ??= null;
    for (const t of db.trips) t.assignmentType ??= 'primary';
    // Databases created with the FICTIONAL sample data (plates "DEMO-…") get the fictional sample
    // operators too, so the evaluation data stays complete. Real units are left "not recorded".
    for (const o of SAMPLE_OPERATORS) {
      const units = db.vehicles.filter((v) => o.vehicles.includes(v.id) && v.plateNumber.startsWith('DEMO-') && v.cooperativeId === o.cooperativeId);
      if (!units.length || db.operators.some((x) => x.id === o.id)) continue;
      const { vehicles: _v, ...record } = o;
      void _v;
      db.operators.push({ ...record, createdAt: db.seededAt || Date.now() });
      for (const v of units) v.operatorId ??= o.id;
    }
  }
  if (fromVersion < 7) {
    // v7: waiting signals have their own "completed" status (Done Waiting), and automatically
    // generated sample trips are flagged so background jobs never touch trips a person started.
    // Mark the sample jeepneys' currently open simulated trips (fictional DEMO units only).
    const sampleUnits = new Set<string>(SAMPLE_LIVE_VEHICLES);
    for (const t of db.trips) {
      const v = db.vehicles.find((x) => x.id === t.vehicleId);
      const open = t.lifecycle === 'available' || t.lifecycle === 'in_transit';
      if (open && sampleUnits.has(t.vehicleId) && v?.plateNumber.startsWith('DEMO-') && t.gpsMode !== 'device') t.sample = true;
    }
  }
  db.schemaVersion = SCHEMA_VERSION;
  return db;
}

/**
 * Consistency repair run at every start (idempotent): fills records that later features rely on.
 * Returns true when something was added.
 */
export function repairDatabase(db: AppDatabase): boolean {
  let changed = false;
  if (!db.documentTypes?.length) {
    db.documentTypes = defaultDocumentTypes();
    changed = true;
  }
  db.driverDocuments ??= [];
  db.vehicleAssignments ??= [];
  db.operators ??= [];
  db.driverAuthorizations ??= [];
  db.vehicleRecords ??= [];
  for (const d of db.drivers) {
    if (!d.vehicleId) continue;
    const open = db.vehicleAssignments.find((a) => a.driverId === d.id && a.endedAt === null);
    if (open?.vehicleId === d.vehicleId) continue;
    if (open) open.endedAt = Date.now();
    db.vehicleAssignments.push({ id: `ASG-${d.id.replace(/\W/g, '')}-${db.vehicleAssignments.length + 1}`, driverId: d.id, vehicleId: d.vehicleId, startedAt: d.createdAt, endedAt: null });
    changed = true;
  }
  return changed;
}
