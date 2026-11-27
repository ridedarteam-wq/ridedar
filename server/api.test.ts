/**
 * API integration tests: a real server, a real SQLite file and real HTTP requests.
 * Covers authentication, role isolation, privacy scoping and the cross-role trip workflow.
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
const dbFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ridedar-test-')), 'test.sqlite');

/** Minimal browser stand-in: keeps the cookies the server sets, per portal path. */
class Client {
  cookies = new Map<string, string>();
  async call(method: string, url: string, body?: unknown, headers: Record<string, string> = { 'x-ridedar-client': 'web' }) {
    const cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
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

describe('authentication and authorization', () => {
  it('serves public route information without an account', async () => {
    const r = await new Client().get('/api/public/overview');
    expect(r.ok).toBe(true);
    expect(r.value.map((x: { name: string }) => x.name)).toEqual(['San Fernando ↔ Naga City', 'Minalabac ↔ Naga City', 'Pamplona ↔ Naga City', 'Pasacao ↔ Naga City']);
  });

  it('registers a commuter, stores only a scrypt hash and never returns it', async () => {
    const c = new Client();
    const r = await c.post('/api/commuter/auth/register', { fullName: 'Ana Test', email: 'ana@test.ph', phone: '', password: 'secret123' });
    expect(r.status).toBe(200);
    expect(JSON.stringify(r)).not.toContain('passwordHash');
    const stored = rd.store.db.users.find((u) => u.login === 'ana@test.ph')!;
    expect(stored.passwordHash).toMatch(/^scrypt\$/);
    expect(stored.passwordHash).not.toContain('secret123');
    expect((await c.get('/api/commuter/session')).ok).toBe(true);
  });

  it('denies a commuter every driver and administrator endpoint', async () => {
    const c = await login('commuter', 'commuter@ridedar.demo', 'commuter123');
    const token = c.cookies.get('rd_commuter')!;
    expect((await c.get('/api/admin/state')).status).toBe(401);
    expect((await c.get('/api/driver/state')).status).toBe(401);
    // Replaying the commuter token as an admin/driver cookie does not work either: sessions are bound to a portal.
    const forged = new Client();
    forged.cookies.set('rd_admin', token);
    forged.cookies.set('rd_driver', token);
    expect((await forged.get('/api/admin/state')).status).toBe(401);
    expect((await forged.post('/api/admin/drivers', { id: 'DRV-099' })).status).toBe(401);
    expect((await forged.get('/api/driver/state')).status).toBe(401);
  });

  it('rejects state-changing requests that do not come from the RideDar web client', async () => {
    const c = new Client();
    const r = await c.call('POST', '/api/commuter/auth/login', { login: 'x', password: 'y' }, {});
    expect(r.status).toBe(403);
  });

  it('rate-limits repeated failed logins', async () => {
    const c = new Client();
    for (let i = 0; i < 5; i++) expect((await c.post('/api/driver/auth/login', { login: 'DRV-015', password: 'wrong-password' })).status).toBe(401);
    const blocked = await c.post('/api/driver/auth/login', { login: 'DRV-015', password: 'driver123' });
    expect(blocked.status).toBe(429);
    expect(blocked.error).toMatch(/Too many failed attempts/);
  });

  it('ends the session on logout', async () => {
    const c = await login('commuter', 'commuter@ridedar.demo', 'commuter123');
    const token = c.cookies.get('rd_commuter')!;
    await c.post('/api/commuter/auth/logout');
    const replay = new Client();
    replay.cookies.set('rd_commuter', token);
    expect((await replay.get('/api/commuter/state')).status).toBe(401);
  });
});

describe('privacy scoping and the cross-role workflow', () => {
  it('delivers a waiting signal only to the assigned driver, without commuter identity', async () => {
    const commuter = await login('commuter', 'commuter@ridedar.demo', 'commuter123');
    const state = (await commuter.get('/api/commuter/state')).snapshot!;
    expect(state.users).toHaveLength(1);
    // Commuters see drivers' public identification only (for safety), never private records.
    const j014Driver = state.drivers.find((d) => d.id === 'DRV-014')!;
    expect(j014Driver.fullName).toBe('Joelan Simp Dalangin');
    for (const d of state.drivers) {
      expect(d.licenseNumber).toBe('');
      expect(d.contactNumber).toBe('');
      expect(d.email).toBeNull();
      expect(d.licenseExpiry).toBeNull();
      expect(d.userId).toBe('');
    }
    expect(state.driverDocuments).toEqual([]);
    expect(state.vehicles.find((v) => v.id === 'J-014')!.plateNumber).toBe('DEMO-014');
    const trip = state.trips.find((t) => t.vehicleId === 'J-014' && t.lifecycle === 'in_transit')!;
    const route = state.routes.find((r) => r.id === trip.routeId)!;
    const ahead = pointAlong(directedPath(route, 'outbound'), 0.85);

    const sent = await commuter.post('/api/commuter/waiting', { tripId: trip.id, coordinates: ahead, accuracy: 20, source: 'device' });
    expect(sent.status, sent.error).toBe(200);
    const duplicate = await commuter.post('/api/commuter/waiting', { tripId: trip.id, coordinates: ahead, accuracy: 20, source: 'device' });
    expect(duplicate.status).toBe(409);

    const driver = await login('driver', 'DRV-014', 'driver123');
    const ds = (await driver.get('/api/driver/state')).snapshot!;
    const pin = ds.waitingSignals.find((w) => w.id === sent.value.id)!;
    expect(pin.commuterId).toBe('');
    expect(pin.coordinates).toEqual(ahead.map((n) => Number(n.toFixed(6)))); // stored at ~0.1 m precision
    const note = ds.userNotifications.find((n) => n.waitingSignalId === sent.value.id)!;
    expect(note.title).toBe('Commuter Waiting Nearby');
    expect(note.body).toMatch(/^A commuter has sent a waiting signal along your route\. Area: /);

    const other = await login('driver', 'DRV-016', 'driver123');
    const os = (await other.get('/api/driver/state')).snapshot!;
    expect(os.waitingSignals.some((w) => w.id === sent.value.id)).toBe(false);
    expect(os.userNotifications.some((n) => n.waitingSignalId === sent.value.id)).toBe(false);

    const admin = await login('admin', 'admin', 'admin123');
    const as = (await admin.get('/api/admin/state')).snapshot!;
    const hidden = as.waitingSignals.find((w) => w.id === sent.value.id)!;
    expect(hidden.coordinates).toEqual([0, 0]);
    expect(as.users.some((u) => u.role === 'commuter')).toBe(false);
    expect(JSON.stringify(as)).not.toContain('scrypt$');

    const done = await commuter.post(`/api/commuter/waiting/${sent.value.id}/done`);
    expect(done.ok).toBe(true);
    expect(rd.store.db.waitingSignals.find((w) => w.id === sent.value.id)!.status).toBe('completed');
    // Done Waiting never touches the trip.
    expect(rd.store.db.trips.find((t) => t.id === sent.value.tripId)!.lifecycle).toBe('in_transit');
  });

  it('admin-created driver must change the temporary password, then can run a trip that reaches the admin', async () => {
    const admin = await login('admin', 'admin', 'admin123');
    const created = await admin.post('/api/admin/drivers', { id: 'DRV-030', fullName: 'Test Driver', licenseNumber: '', contactNumber: '', cooperativeId: 'coop-pamplona', vehicleId: '', temporaryPassword: 'Temp1234' });
    expect(created.status, created.error).toBe(200);
    // Assign a newly registered jeepney.
    const v = await admin.call('POST', '/api/admin/vehicles', { id: 'J-030', plateNumber: 'TST-030', routeId: 'pamplona', variantId: 'pam-main', status: 'active' });
    expect(v.status, v.error).toBe(200);
    const assigned = await admin.call('PATCH', '/api/admin/drivers/DRV-030', { fullName: 'Test Driver', licenseNumber: '', contactNumber: '', vehicleId: 'J-030' });
    expect(assigned.status, assigned.error).toBe(200);

    const driver = await login('driver', 'DRV-030', 'Temp1234');
    expect((await driver.get('/api/driver/session')).value.user.mustChangePassword).toBe(true);
    expect((await driver.post('/api/driver/trips', { direction: 'outbound', start: true, gpsMode: 'simulated' })).code).toBe('password_change_required');
    expect((await driver.post('/api/driver/auth/password', { currentPassword: 'Temp1234', newPassword: 'NewPass987' })).ok).toBe(true);

    const started = await driver.post('/api/driver/trips', { direction: 'outbound', start: true, gpsMode: 'simulated' });
    expect(started.status, started.error).toBe(200);
    expect(started.value.lifecycle).toBe('in_transit');
    const live = (await admin.get('/api/admin/state')).snapshot!;
    expect(live.trips.find((t) => t.id === started.value.id)?.lifecycle).toBe('in_transit');

    const ended = await driver.post(`/api/driver/trips/${started.value.id}/end`);
    expect(ended.status, ended.error).toBe(200);
    const after = (await admin.get('/api/admin/state')).snapshot!;
    expect(after.trips.find((t) => t.id === started.value.id)?.lifecycle).toBe('completed');
    expect(after.adminNotifications.some((n) => n.title === 'J-030 completed outbound trip')).toBe(true);

    const audit = await admin.get('/api/admin/audit');
    const actions = audit.value.map((a: { action: string }) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['driver.create', 'vehicle.create', 'driver.update', 'driver.password_changed']));
  });

  it('deactivating a driver ends their session immediately', async () => {
    const driver = await login('driver', 'DRV-018', 'driver123');
    const admin = await login('admin', 'admin', 'admin123');
    expect((await admin.post('/api/admin/drivers/DRV-018/status', { status: 'deactivated' })).ok).toBe(true);
    expect((await driver.get('/api/driver/state')).status).toBe(401);
    const again = await new Client().post('/api/driver/auth/login', { login: 'DRV-018', password: 'driver123' });
    expect(again.status).toBe(403);
  });

  it('serves an expiring, revocable Trusted Contact link with only the chosen fields', async () => {
    const commuter = await login('commuter', 'commuter@ridedar.demo', 'commuter123');
    const state = (await commuter.get('/api/commuter/state')).snapshot!;
    const trip = state.trips.find((t) => t.vehicleId === 'J-016')!;
    const share = await commuter.post('/api/commuter/shares', { tripId: trip.id, contactLabel: 'Mama', fields: { tripDetails: true, vehicleLocation: true, myLocation: false, eta: false }, durationMin: 30 });
    expect(share.status, share.error).toBe(200);
    const contact = new Client();
    const view = await contact.get(`/api/public/share/${share.value.token}`);
    expect(view.ok).toBe(true);
    // Shared trip details identify the jeepney and driver (plate + public name) for safety...
    expect(view.value.view.vehicles[0].plateNumber).toBe('DEMO-016');
    expect(view.value.view.drivers[0].fullName).toBe('Ramon Villanueva');
    // ...but never private driver records.
    expect(view.value.view.drivers[0].licenseNumber).toBe('');
    expect(JSON.stringify(view.value)).not.toContain('DEMO-LIC');
    // Without "trip details", the driver and plate are not shared at all.
    const minimal = await commuter.post('/api/commuter/shares', { tripId: trip.id, contactLabel: 'Kuya', fields: { tripDetails: false, vehicleLocation: true, myLocation: false, eta: false }, durationMin: 30 });
    const minimalView = await new Client().get(`/api/public/share/${minimal.value.token}`);
    expect(minimalView.value.view.drivers).toEqual([]);
    expect(minimalView.value.view.vehicles[0].plateNumber).toBe('');
    await commuter.post(`/api/commuter/shares/${share.value.id}/stop`);
    const stopped = await contact.get(`/api/public/share/${share.value.token}`);
    expect(stopped.status).toBe(410);
    expect(stopped.error).toBe('The commuter has stopped sharing.');
  });

  it('stores driver documents privately: admins only, content-checked, never at a public URL', async () => {
    const admin = await login('admin', 'admin', 'admin123');
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4ff0000000049454e44ae426082', 'hex');
    // Content must match the declared type.
    const fake = await admin.post('/api/admin/drivers/DRV-014/documents', { typeId: 'DT-ID', fileName: 'id.png', mimeType: 'image/png', dataBase64: Buffer.from('<html>not an image</html>').toString('base64') });
    expect(fake.status).toBe(400);
    // Licence requires an expiry date.
    const noExpiry = await admin.post('/api/admin/drivers/DRV-014/documents', { typeId: 'DT-LICENSE', fileName: 'license.png', mimeType: 'image/png', dataBase64: png.toString('base64') });
    expect(noExpiry.status).toBe(422);
    const up = await admin.post('/api/admin/drivers/DRV-014/documents', { typeId: 'DT-LICENSE', fileName: '../../license.png', mimeType: 'image/png', dataBase64: png.toString('base64'), expiresOn: '2030-01-31' });
    expect(up.status, up.error).toBe(200);
    const meta = up.snapshot!.driverDocuments.find((d) => d.id === up.value.id)!;
    expect(meta.storageKey).toBe(''); // never revealed
    expect(meta.fileName).not.toContain('/');
    expect(meta.status).toBe('pending');

    const fileUrl = `/api/admin/documents/${up.value.id}/file`;
    const asAdmin = await fetch(base + fileUrl, { headers: { cookie: `rd_admin=${admin.cookies.get('rd_admin')}` } });
    expect(asAdmin.status).toBe(200);
    expect(asAdmin.headers.get('content-type')).toBe('image/png');
    expect(Buffer.from(await asAdmin.arrayBuffer()).equals(png)).toBe(true);

    const commuter = await login('commuter', 'commuter@ridedar.demo', 'commuter123');
    expect((await fetch(base + fileUrl)).status).toBe(401);
    expect((await fetch(base + fileUrl, { headers: { cookie: `rd_admin=${commuter.cookies.get('rd_commuter')}` } })).status).toBe(401);
    const driver = await login('driver', 'DRV-014', 'driver123');
    expect((await fetch(base + fileUrl, { headers: { cookie: `rd_admin=${driver.cookies.get('rd_driver')}` } })).status).toBe(401);
    expect(JSON.stringify((await commuter.get('/api/commuter/state')).snapshot)).not.toContain(up.value.id);

    const verified = await admin.call('PATCH', `/api/admin/documents/${up.value.id}`, { status: 'verified', expiresOn: '2030-01-31', note: 'Checked against original.' });
    expect(verified.ok).toBe(true);
    const removed = await admin.call('DELETE', `/api/admin/documents/${up.value.id}`);
    expect(removed.ok).toBe(true);
    expect((await fetch(base + fileUrl, { headers: { cookie: `rd_admin=${admin.cookies.get('rd_admin')}` } })).status).toBe(404);
  });

  it('keeps jeepney assignment history and blocks double assignment', async () => {
    const admin = await login('admin', 'admin', 'admin123');
    const clash = await admin.call('PATCH', '/api/admin/drivers/DRV-015', { fullName: 'Arnel Reyes', licenseNumber: '', contactNumber: '', vehicleId: 'J-008' });
    expect(clash.status).toBe(409); // J-008 already belongs to DRV-008
    const move = await admin.call('PATCH', '/api/admin/drivers/DRV-015', { fullName: 'Arnel Reyes', licenseNumber: '', contactNumber: '', vehicleId: null });
    expect(move.ok).toBe(true);
    const hist = move.snapshot!.vehicleAssignments.filter((a) => a.driverId === 'DRV-015');
    expect(hist).toHaveLength(1);
    expect(hist[0].vehicleId).toBe('J-015');
    expect(hist[0].endedAt).not.toBeNull();
    const back = await admin.call('PATCH', '/api/admin/drivers/DRV-015', { fullName: 'Arnel Reyes', licenseNumber: '', contactNumber: '', vehicleId: 'J-015' });
    expect(back.snapshot!.vehicleAssignments.filter((a) => a.driverId === 'DRV-015' && a.endedAt === null)).toHaveLength(1);
    // Details-only edits (no vehicleId key) leave the assignment alone.
    const details = await admin.call('PATCH', '/api/admin/drivers/DRV-015', { fullName: 'Arnel Reyes', licenseNumber: 'N01-99-000001', contactNumber: '09171234567', email: 'arnel@example.com', licenseExpiry: '2029-06-30' });
    expect(details.ok).toBe(true);
    const rec = details.snapshot!.drivers.find((d) => d.id === 'DRV-015')!;
    expect(rec.vehicleId).toBe('J-015');
    expect(rec.licenseExpiry).toBe('2029-06-30');
    const bad = await admin.call('PATCH', '/api/admin/drivers/DRV-015', { fullName: 'Arnel Reyes', licenseNumber: '', contactNumber: 'call me', licenseExpiry: '2029-02-30' });
    expect(bad.status).toBe(422);
  });

  it('persists records to SQLite across a restart', async () => {
    const before = rd.store.db.users.length;
    const second = createRideDarServer(loadServerConfig({ RIDEDAR_DATABASE_PATH: dbFile, RIDEDAR_EVALUATION_MODE: 'false' }));
    expect(second.store.db.users.length).toBe(before);
    expect(second.store.db.drivers.some((d) => d.id === 'DRV-030')).toBe(true);
    second.close();
  });
});
