/**
 * Server configuration, read from environment variables (see .env.example).
 * Secrets such as the initial administrator password are never hard-coded for production.
 */
import path from 'node:path';

export interface ServerConfig {
  production: boolean;
  databasePath: string;
  admin: { login: string; password: string };
  /** Seed fictional sample drivers, jeepneys, commuters and trips when the database is created. */
  sampleData: boolean;
  /** Enables labelled simulated GPS / simulated commuter location and the sample-trip refresh tool. */
  evaluationMode: boolean;
  /** Test-only endpoint that wipes and reseeds the database. Never enable in production. */
  allowTestReset: boolean;
  /** Set when running behind HTTPS so cookies get the Secure flag. */
  secureCookies: boolean;
  trustProxy: boolean;
}

const flag = (v: string | undefined, fallback: boolean) => (v == null || v === '' ? fallback : /^(1|true|yes|on)$/i.test(v));

export function loadServerConfig(env: Record<string, string | undefined> = process.env): ServerConfig {
  const production = env.NODE_ENV === 'production';
  const adminPassword = env.RIDEDAR_ADMIN_PASSWORD ?? '';
  if (production && adminPassword.length < 12) {
    throw new Error('RIDEDAR_ADMIN_PASSWORD (min. 12 characters) is required in production to provision the administrator account.');
  }
  if (production && flag(env.RIDEDAR_ALLOW_TEST_RESET, false)) {
    throw new Error('RIDEDAR_ALLOW_TEST_RESET must not be enabled in production.');
  }
  return {
    production,
    databasePath: path.resolve(process.cwd(), env.RIDEDAR_DATABASE_PATH || 'server/data/ridedar.sqlite'),
    admin: {
      login: (env.RIDEDAR_ADMIN_USERNAME || 'admin').trim(),
      // Development fallback only; documented in the README and refused in production (above).
      password: adminPassword || 'admin123',
    },
    sampleData: flag(env.RIDEDAR_SAMPLE_DATA, !production),
    evaluationMode: flag(env.RIDEDAR_EVALUATION_MODE, !production),
    allowTestReset: flag(env.RIDEDAR_ALLOW_TEST_RESET, false),
    secureCookies: flag(env.RIDEDAR_SECURE_COOKIES, production),
    trustProxy: flag(env.RIDEDAR_TRUST_PROXY, false),
  };
}
