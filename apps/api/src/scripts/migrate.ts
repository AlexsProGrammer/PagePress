// PagePress v0.0.25 - 2026-12-30
// Upgrades the database without starting the server: pnpm db:migrate
// DATABASE_URL selects the database, as for the server.

import { closeDatabase, initializeDatabase } from '../lib/db.js';

initializeDatabase({ info: console.log, warn: console.warn })
  .then(() => console.log('The database is up to date.'))
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(closeDatabase);
