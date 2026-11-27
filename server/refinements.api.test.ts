/**
 * API tests for the HCI final refinements, against a real server, SQLite file and HTTP:
 * server-enforced privacy of operator records, jeepney registration with links, substitute drivers
 * across the admin / driver / commuter roles, the single-active waiting rule and login error codes.
 */
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createRideDarServer, type RideDarServer } from './app';
import { loadServerConfig } from './config';
import { pointAlong } from '../src/lib/geo';
import { directedPath } from '../src/lib/trips';
import type { Snapshot } from '../src/types';

let rd: RideDarServer;
let server: http.Server;
let base = '';
const dbFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ridedar-refine-')), 'test.sqlite');

class Client {
  cookies = new Map<string, string>();
  async call(method: string, url: string, body?: unknown) {
    const cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', 'x-ridedar-client': 'web', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const [k, v] = pair.split('=');
      if (v) this.cookies.set(k, v);
      else this.cookies.delete(k);
    }
    const json = (await res.json()) as { ok: boolean; error?: string; code?: string; value?: any; snapshot?: Snapshot };
    return { status: res.status, ...json };
  }
  get = (url: string) => this.call('GET', url);
  post = (url: string, body: unknown = {}) => this.call('POST', url, body);
}

async function login(portal: 'commuter' | 'driver' | 'admin', id: string, password: string) {
  const c = new Client();
  const r = await c.post(`/api/${portal}/auth/login`, { login: id, password });
  expect(r.status, r.error).toBe(200);
  return c;
}

beforeAll(async () => {
  rd = createRideDarServer(loadServerConfig({ RIDEDAR_DATABASE_PATH: dbFile, RIDEDAR_EVALUATION_MODE: 'true', RIDEDAR_SAMPLE_DATA: 'true' }));
  server = http.createServer(rd.app);
  rd.attachWebSockets(server);
  await new Promise<void>((r) => server.listen(0, r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
}, 30_000);

afterAll(() => {
  server.close();
  rd.close();
});

describe('A. incorrect credentials', () => {
  it('returns one generic message with code "auth" for a wrong password AND an unknown login', async () => {
    const c = new Client();
    const wrongPw = await c.post('/api/commuter/auth/login', { login: 'commuter@ridedar.demo', password: 'nope12345' });
    const unknown = await c.post('/api/commuter/auth/login', { login: 'nobody@ridedar.demo', password: 'nope12345' });
    expect(wrongPw.status).toBe(401);
    expect(wrongPw.code).toBe('auth');
    // Same text for both: the response does not reveal which field was wrong.
    expect(unknown.error).toBe(wrongPw.error);
    const admin = await c.post('/api/admin/auth/login', { login: 'admin', password: 'wrong-pass1' });
    expect(admin.code).toBe('auth');
  });
});

describe('privacy: operator and supporting records stay with administrators', () => {
  it('commuters and drivers never receive operators, authorisations, records or operator links', async () => {
    const commuter = await login('commuter', 'commuter@ridedar.demo', 'commuter123');
    const s = (await commuter.get('/api/commuter/state')).snapshot!;
    expect(s.operators).toEqual([]);
    expect(s.vehicleRecords).toEqual([]);
    expect(s.driverAuthorizations).toEqual([]);
    expect(s.vehicles.length).toBeGreaterThan(0);
    expect(s.vehicles.every((v) => !v.operatorId)).toBe(true);
    expect(JSON.stringify(s)).not.toContain('Belmonte');
    const driver = await login('driver', 'DRV-014', 'driver123');
    const d = (await driver.get('/api/driver/state')).snapshot!;
    expect(d.operators).toEqual([]);
    expect(JSON.stringify(d)).not.toContain('DEMO-OPR');
    // The admin APIs refuse other roles (server-side, not just hidden buttons).
    expect((await commuter.post('/api/admin/operators', { fullName: 'X', cooperativeId: 'coop-pamplona' })).status).toBe(401);
    expect((await driver.post('/api/admin/authorizations', {})).status).toBe(401);
  });
});

describe('E. jeepney registration links operator, cooperative and driver', () => {
  it('registers a unit with a new operator, a primary driver and a supporting record in one request', async () => {
    const admin = await login('admin', 'admin', 'admin123');
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
    const r = await admin.post('/api/admin/vehicles', {
      id: 'J-095',
      plateNumber: 'TST-0095',
      routeId: 'pamplona',
      variantId: 'pam-main',
      status: 'active',
      newOperator: { fullName: 'API Test Operator', registrationRef: 'API-OPR-1', contactNumber: '', email: '', note: '' },
      primaryDriverId: 'DRV-060',
      assignmentEffectiveDate: today,
      records: [{ recordType: 'Certificate of Registration (CR)', reference: 'CR-95', expiresOn: '', status: 'pending', note: '' }],
    });
    expect(r.status, r.error).toBe(200);
    const s = r.snapshot!;
    const v = s.vehicles.find((x) => x.id === 'J-095')!;
    const op = s.operators.find((o) => o.id === v.operatorId)!;
    expect(op.fullName).toBe('API Test Operator');
    expect(op.cooperativeId).toBe('coop-pamplona');
    expect(v.cooperativeId).toBe('coop-pamplona');
    expect(s.drivers.find((d) => d.id === 'DRV-060')!.vehicleId).toBe('J-095');
    expect(s.vehicleRecords.filter((x) => x.vehicleId === 'J-095')).toHaveLength(1);
    expect(s.vehicleRecords.every((x) => x.storageKey === null || x.storageKey === 'stored')).toBe(true);

    // A failing registration changes nothing (one transaction): the operator is not created.
    const before = s.operators.length;
    const bad = await admin.post('/api/admin/vehicles', { id: 'J-096', plateNumber: 'TST-0095', routeId: 'pamplona', variantId: 'pam-main', status: 'active', newOperator: { fullName: 'Ghost Operator' } });
    expect(bad.status).toBe(400);
    const after = (await admin.get('/api/admin/state')).snapshot!;
    expect(after.operators).toHaveLength(before);
    expect(after.operators.some((o) => o.fullName === 'Ghost Operator')).toBe(false);
  });
});

describe('G. substitute driver across admin, driver and commuter', () => {
  it('lets the substitute run the trip under their own name; the primary driver is blocked', async () => {
    const admin = await login('admin', 'admin', 'admin123');
    const now = Date.now();
    const auth = await admin.post('/api/admin/authorizations', { vehicleId: 'J-015', substituteDriverId: 'DRV-060', reason: 'Primary driver on leave', startsAt: now, endsAt: now + 4 * 3600_000 });
    expect(auth.status, auth.error).toBe(200);

    const primary = await login('driver', 'DRV-015', 'driver123');
    const blocked = await primary.post('/api/driver/trips', { direction: 'outbound', start: true, gpsMode: 'simulated' });
    expect(blocked.status).toBe(409);
    expect(blocked.code).toBe('substituted');

    const sub = await login('driver', 'DRV-060', 'driver123');
    const subState = (await sub.get('/api/driver/state')).snapshot!;
    expect(subState.vehicles.map((v) => v.id).sort()).toEqual(['J-015', 'J-095']);
    const trip = await sub.post('/api/driver/trips', { direction: 'outbound', start: true, gpsMode: 'simulated' });
    expect(trip.status, trip.error).toBe(200);

    // The commuter sees the CURRENT authorised driver on the trip card.
    const commuter = await login('commuter', 'commuter@ridedar.demo', 'commuter123');
    const cs = (await commuter.get('/api/commuter/state')).snapshot!;
    const t = cs.trips.find((x) => x.id === trip.value.id)!;
    expect(t.vehicleId).toBe('J-015');
    expect(cs.drivers.find((d) => d.id === t.driverId)!.fullName).toBe('Noel Rivera');

    // Admin cannot end the authorisation mid-trip; history keeps the trip's actual driver.
    const early = await admin.post(`/api/admin/authorizations/${auth.value.id}/revoke`);
    expect(early.status).toBe(409);
    expect((await sub.post(`/api/driver/trips/${trip.value.id}/end`)).status).toBe(200);
    expect((await admin.post(`/api/admin/authorizations/${auth.value.id}/revoke`)).status).toBe(200);
    const as = (await admin.get('/api/admin/state')).snapshot!;
    const done = as.trips.find((x) => x.id === trip.value.id)!;
    expect(done).toMatchObject({ driverId: 'DRV-060', assignmentType: 'substitute', lifecycle: 'completed' });
    expect(as.driverAuthorizations.find((a) => a.id === auth.value.id)).toMatchObject({ revokedBy: 'admin', primaryDriverId: 'DRV-015', operatorId: 'OPR-002' });
  });
});

describe('C. one active waiting request per commuter', () => {
  it('refuses a second jeepney with code "active_elsewhere" instead of silently replacing', async () => {
    const commuter = await login('commuter', 'maria@ridedar.demo', 'commuter123');
    const s = (await commuter.get('/api/commuter/state')).snapshot!;
    // The sample commuter Maria already waits for J-014 (seed). Try J-016 (inbound San Fernando).
    const active = s.waitingSignals.find((w) => w.status === 'active');
    expect(active?.vehicleId).toBe('J-014');
    const j016 = s.trips.find((t) => t.vehicleId === 'J-016')!;
    const route = s.routes.find((r) => r.id === 'san-fernando')!;
    const at = pointAlong(directedPath(route, 'inbound'), 0.85);
    const r = await commuter.post('/api/commuter/waiting', { tripId: j016.id, coordinates: at, accuracy: 20, source: 'device' });
    expect(r.status).toBe(409);
    expect(r.code).toBe('active_elsewhere');
    const still = (await commuter.get('/api/commuter/state')).snapshot!.waitingSignals.find((w) => w.id === active!.id)!;
    expect(still.status).toBe('active');
  });
});
