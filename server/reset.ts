/**
 * `npm run db:reset` — deletes all records and recreates the initial database
 * (administrator account from RIDEDAR_ADMIN_USERNAME / RIDEDAR_ADMIN_PASSWORD, plus sample data
 * unless RIDEDAR_SAMPLE_DATA=false). Stop the running server first.
 */
import { loadEnvFiles } from './env';
import { loadServerConfig } from './config';
import { RideDarStore } from './store';
import { scryptHasher } from './security';

loadEnvFiles();
const config = loadServerConfig();
const store = new RideDarStore(config, scryptHasher);
store.reset();
const counts = { users: store.db.users.length, drivers: store.db.drivers.length, jeepneys: store.db.vehicles.length, trips: store.db.trips.length };
store.close();
console.log(`[RideDar] Database reset at ${config.databasePath}`, counts);
