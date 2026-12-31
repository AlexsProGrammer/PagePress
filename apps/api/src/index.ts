// PagePress v0.0.48 - 2026-12-31
// Process entry point. When a plugin broke the last start, its backup is restored first: server.ts,
// which opens the database, is only imported afterwards

import { recoverPlugins } from './lib/plugins/recovery.js';

async function main(): Promise<void> {
  await recoverPlugins();
  const { start } = await import('./server.js');
  await start();
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
