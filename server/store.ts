/**
 * Persistent storage (SQLite, via Node's built-in `node:sqlite`).
 *
 * Each RideDar collection is its own table (id + JSON document). The current state is also kept in
 * memory for fast reads; every change runs a business rule on a draft and, only if the rule
 * succeeds, writes the changed rows inside one transaction before the new state becomes visible.
 * Sessions and the audit log are separate tables and are never sent to browsers.
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { AppDatabase, AuditEntry, Portal, Result, SystemSettings } from '../src/types';
import type { PasswordHasher } from '../src/services/rules';
import { createSeedDatabase, SCHEMA_VERSION } from '../src/data/seed';
import { migrateDatabase, repairDatabase } from '../src/data/migrations';
import { newId } from '../src/lib/ids';
import type { ServerConfig } from './config';
import { newSessionToken, SESSION_IDLE_MS, SESSION_TTL_MS, sha256 } from './security';

const TABLES = {
  users: 'users',
  cooperatives: 'cooperatives',
  routes: 'routes',
  vehicles: 'vehicles',
  operators: 'vehicle_operators',
  drivers: 'drivers',
  vehicleAssignments: 'vehicle_assignments',
  driverAuthorizations: 'driver_authorizations',
  documentTypes: 'document_types',
  driverDocuments: 'driver_documents',
  vehicleRecords: 'vehicle_records',
  trips: 'trips',
  waitingSignals: 'waiting_signals',
  shares: 'trip_shares',
  shareAccessLog: 'share_access_log',
  violations: 'violations',
  adminNotifications: 'admin_notifications',
  userNotifications: 'user_notifications',
} as const;
type CollectionKey = keyof typeof TABLES;
const KEYS = Object.keys(TABLES) as CollectionKey[];

/** Loads node:sqlite without printing its "experimental" warning on every start. */
function loadSqlite(): typeof import('node:sqlite') {
  const original = process.emitWarning;
  process.emitWarning = ((warning: string | Error, ...rest: unknown[]) => {
    const text = typeof warning === 'string' ? warning : warning?.message;
    if (text?.includes('SQLite')) return;
    return (original as (...a: unknown[]) => void).call(process, warning, ...rest);
  }) as typeof process.emitWarning;
  try {
    return process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
  } finally {
    process.emitWarning = original;
  }
}

export interface SessionRecord {
  tokenHash: string;
  userId: string;
  portal: Portal;
  createdAt: number;
  expiresAt: number;
  lastSeenAt: number;
}

export class RideDarStore {
  db!: AppDatabase;
  private sql: DatabaseSync;
  private cache = {} as Record<CollectionKey, Map<string, string>>;
  private settingsJson = '';
  private listeners = new Set<() => void>();
  /** Private folder for uploaded driver documents (outside any web-served directory). */
  readonly uploadDir: string;

  constructor(
    private readonly config: ServerConfig,
    private readonly hasher: PasswordHasher,
  ) {
    fs.mkdirSync(path.dirname(config.databasePath), { recursive: true });
    this.uploadDir = `${config.databasePath}-uploads`;
    fs.mkdirSync(this.uploadDir, { recursive: true, mode: 0o700 });
    const { DatabaseSync } = loadSqlite();
    this.sql = new DatabaseSync(config.databasePath);
    this.sql.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 3000;');
    this.createSchema();
    const row = this.sql.prepare(`SELECT value FROM meta WHERE key = 'schemaVersion'`).get() as { value: string } | undefined;
    const version = row ? Number(row.value) : 0;
    if (!version) this.seed();
    else if (version > SCHEMA_VERSION) throw new Error(`Database schema v${version} is newer than this RideDar version (v${SCHEMA_VERSION}).`);
    else {
      this.loadAll();
      if (version < SCHEMA_VERSION) {
        // Upgrade in place: existing accounts, trips and records are kept.
        const migrated = migrateDatabase(structuredClone(this.db), version);
        this.persist(migrated);
        this.sql.prepare(`UPDATE meta SET value = ? WHERE key = 'schemaVersion'`).run(String(SCHEMA_VERSION));
        this.db = migrated;
        console.log(`[RideDar] Database upgraded from schema v${version} to v${SCHEMA_VERSION}.`);
      }
      const repaired = structuredClone(this.db);
      if (repairDatabase(repaired)) {
        this.persist(repaired);
        this.db = repaired;
        console.log('[RideDar] Database consistency repair applied (document types / jeepney assignments).');
      }
    }
  }

  /* ---------------------------------------------------------------- */
  /* Private document files                                             */
  /* ---------------------------------------------------------------- */

  /** Stores bytes under a random, unguessable name and returns that storage key. */
  saveUpload(data: Buffer): string {
    const key = `${randomBytes(24).toString('hex')}.bin`;
    fs.writeFileSync(path.join(this.uploadDir, key), data, { mode: 0o600 });
    return key;
  }

  /** Absolute path for a storage key, or null if the key is malformed or the file is missing. */
  uploadPath(key: string): string | null {
    if (!/^[0-9a-f]{48}\.bin$/.test(key)) return null;
    const p = path.join(this.uploadDir, key);
    return fs.existsSync(p) ? p : null;
  }

  deleteUpload(key: string) {
    const p = this.uploadPath(key);
    if (p) fs.rmSync(p, { force: true });
  }

  private createSchema() {
    const parts = [
      `CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
      `CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL CHECK (json_valid(data)))`,
      ...KEYS.map((k) => `CREATE TABLE IF NOT EXISTS ${TABLES[k]} (id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK (json_valid(data)), updated_at INTEGER NOT NULL)`),
      `CREATE UNIQUE INDEX IF NOT EXISTS users_login_unique ON users (lower(json_extract(data, '$.login')))`,
      `CREATE INDEX IF NOT EXISTS trips_lifecycle ON trips (json_extract(data, '$.lifecycle'))`,
      `CREATE INDEX IF NOT EXISTS waiting_signals_trip ON waiting_signals (json_extract(data, '$.tripId'))`,
      `CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, portal TEXT NOT NULL CHECK (portal IN ('commuter','driver','admin')),
        created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, last_seen_at INTEGER NOT NULL, ip TEXT, user_agent TEXT)`,
      `CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id)`,
      `CREATE TABLE IF NOT EXISTS audit_log (
        id TEXT PRIMARY KEY, at INTEGER NOT NULL, actor_user_id TEXT, actor_login TEXT NOT NULL,
        action TEXT NOT NULL, target TEXT, details TEXT NOT NULL, ip TEXT)`,
      `CREATE INDEX IF NOT EXISTS audit_log_at ON audit_log (at DESC)`,
    ];
    for (const s of parts) this.sql.exec(s);
  }

  /* ---------------------------------------------------------------- */
  /* Load / seed / reset                                                */
  /* ---------------------------------------------------------------- */

  private loadAll() {
    const meta = Object.fromEntries((this.sql.prepare('SELECT key, value FROM meta').all() as { key: string; value: string }[]).map((r) => [r.key, r.value]));
    const settingsRow = this.sql.prepare('SELECT data FROM settings WHERE id = 1').get() as { data: string } | undefined;
    const db = { schemaVersion: Number(meta.schemaVersion), seededAt: Number(meta.seededAt), settings: JSON.parse(settingsRow?.data ?? '{}') as SystemSettings } as AppDatabase;
    for (const k of KEYS) {
      const rows = this.sql.prepare(`SELECT id, data FROM ${TABLES[k]} ORDER BY rowid`).all() as { id: string; data: string }[];
      (db as unknown as Record<string, unknown[]>)[k] = rows.map((r) => JSON.parse(r.data));
      this.cache[k] = new Map(rows.map((r) => [r.id, r.data]));
    }
    this.settingsJson = settingsRow?.data ?? '';
    this.db = db;
  }

  private seed() {
    const seeded = createSeedDatabase(Date.now(), { hash: (p) => this.hasher.hash(p), admin: this.config.admin, sampleData: this.config.sampleData });
    this.tx(() => {
      for (const k of KEYS) this.sql.exec(`DELETE FROM ${TABLES[k]}`);
      this.sql.exec('DELETE FROM settings; DELETE FROM meta; DELETE FROM sessions;');
      const now = Date.now();
      for (const k of KEYS) {
        const ins = this.sql.prepare(`INSERT INTO ${TABLES[k]} (id, data, updated_at) VALUES (?, ?, ?)`);
        for (const row of seeded[k] as { id: string }[]) ins.run(row.id, JSON.stringify(row), now);
      }
      this.sql.prepare('INSERT INTO settings (id, data) VALUES (1, ?)').run(JSON.stringify(seeded.settings));
      const meta = this.sql.prepare('INSERT INTO meta (key, value) VALUES (?, ?)');
      meta.run('schemaVersion', String(SCHEMA_VERSION));
      meta.run('seededAt', String(seeded.seededAt));
    });
    this.loadAll();
  }

  /** Deletes everything and recreates the initial data (used by `npm run db:reset` and tests). */
  reset() {
    this.sql.exec('DELETE FROM audit_log');
    for (const f of fs.readdirSync(this.uploadDir)) fs.rmSync(path.join(this.uploadDir, f), { force: true });
    this.seed();
    this.emit();
  }

  close() {
    this.sql.close();
  }

  private tx(fn: () => void) {
    this.sql.exec('BEGIN IMMEDIATE');
    try {
      fn();
      this.sql.exec('COMMIT');
    } catch (e) {
      this.sql.exec('ROLLBACK');
      throw e;
    }
  }

  /* ---------------------------------------------------------------- */
  /* Mutations                                                          */
  /* ---------------------------------------------------------------- */

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }

  /**
   * Runs a business rule against a copy of the database. On success the changed rows are written
   * in one transaction, then the copy replaces the in-memory state and listeners are notified.
   */
  mutate<T>(rule: (draft: AppDatabase, now: number) => Result<T>): Result<T> {
    const draft = structuredClone(this.db);
    const result = rule(draft, Date.now());
    if (!result.ok) return result;
    try {
      this.persist(draft);
    } catch (e) {
      console.error('[RideDar] Database write failed', e);
      return { ok: false, error: 'The change could not be saved. Please try again.', code: 'storage' };
    }
    this.db = draft;
    this.emit();
    return result;
  }

  private persist(next: AppDatabase) {
    const now = Date.now();
    const plan: { k: CollectionKey; upserts: [string, string][]; deletes: string[]; map: Map<string, string> }[] = [];
    for (const k of KEYS) {
      const prev = this.cache[k];
      const map = new Map<string, string>();
      const upserts: [string, string][] = [];
      for (const row of next[k] as { id: string }[]) {
        const json = JSON.stringify(row);
        map.set(row.id, json);
        if (prev.get(row.id) !== json) upserts.push([row.id, json]);
      }
      const deletes = [...prev.keys()].filter((id) => !map.has(id));
      if (upserts.length || deletes.length) plan.push({ k, upserts, deletes, map });
    }
    const settingsJson = JSON.stringify(next.settings);
    if (!plan.length && settingsJson === this.settingsJson) return;
    this.tx(() => {
      for (const p of plan) {
        const up = this.sql.prepare(`INSERT INTO ${TABLES[p.k]} (id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`);
        for (const [id, json] of p.upserts) up.run(id, json, now);
        const del = this.sql.prepare(`DELETE FROM ${TABLES[p.k]} WHERE id = ?`);
        for (const id of p.deletes) del.run(id);
      }
      if (settingsJson !== this.settingsJson) this.sql.prepare('UPDATE settings SET data = ? WHERE id = 1').run(settingsJson);
    });
    for (const p of plan) this.cache[p.k] = p.map;
    this.settingsJson = settingsJson;
  }

  /* ---------------------------------------------------------------- */
  /* Sessions (only the SHA-256 of each token is stored)                */
  /* ---------------------------------------------------------------- */

  createSession(userId: string, portal: Portal, ip: string | null, userAgent: string | null): string {
    const token = newSessionToken();
    const now = Date.now();
    this.sql
      .prepare('INSERT INTO sessions (token_hash, user_id, portal, created_at, expires_at, last_seen_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(sha256(token), userId, portal, now, now + SESSION_TTL_MS[portal], now, ip, userAgent?.slice(0, 200) ?? null);
    return token;
  }

  /** Validates a token for one portal; enforces absolute and idle expiry. */
  getSession(token: string, portal: Portal): SessionRecord | null {
    if (!token || token.length > 100) return null;
    const hash = sha256(token);
    const row = this.sql.prepare('SELECT * FROM sessions WHERE token_hash = ? AND portal = ?').get(hash, portal) as
      | { token_hash: string; user_id: string; portal: Portal; created_at: number; expires_at: number; last_seen_at: number }
      | undefined;
    if (!row) return null;
    const now = Date.now();
    if (row.expires_at <= now || now - row.last_seen_at > SESSION_IDLE_MS[portal]) {
      this.sql.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash);
      return null;
    }
    if (now - row.last_seen_at > 60_000) this.sql.prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?').run(now, hash);
    return { tokenHash: hash, userId: row.user_id, portal: row.portal, createdAt: row.created_at, expiresAt: row.expires_at, lastSeenAt: now };
  }

  deleteSession(token: string) {
    this.sql.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
  }

  /** Signs a user out everywhere (e.g. after deactivation), optionally keeping one session. */
  deleteSessionsForUser(userId: string, keepTokenHash?: string) {
    if (keepTokenHash) this.sql.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?').run(userId, keepTokenHash);
    else this.sql.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }

  purgeExpiredSessions() {
    this.sql.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
  }

  /* ---------------------------------------------------------------- */
  /* Audit log                                                          */
  /* ---------------------------------------------------------------- */

  audit(entry: Omit<AuditEntry, 'id' | 'at'>) {
    this.sql
      .prepare('INSERT INTO audit_log (id, at, actor_user_id, actor_login, action, target, details, ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(newId('AUD'), Date.now(), entry.actorUserId, entry.actorLogin, entry.action, entry.target, entry.details.slice(0, 500), entry.ip);
  }

  listAudit(limit = 200): AuditEntry[] {
    const rows = this.sql.prepare('SELECT * FROM audit_log ORDER BY at DESC LIMIT ?').all(Math.min(Math.max(1, limit), 1000)) as {
      id: string;
      at: number;
      actor_user_id: string | null;
      actor_login: string;
      action: string;
      target: string | null;
      details: string;
      ip: string | null;
    }[];
    return rows.map((r) => ({ id: r.id, at: r.at, actorUserId: r.actor_user_id, actorLogin: r.actor_login, action: r.action, target: r.target, details: r.details, ip: r.ip }));
  }
}
