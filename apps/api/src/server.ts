// Initializes the database, starts the plugins, listens and handles signals. Imported by index.ts

import * as fs from 'fs';
import { fileURLToPath } from 'url';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.js';
import { APP_VERSION } from './lib/version.js';
import { env } from './lib/env.js';
import { db, initializeDatabase, closeDatabase, users } from './lib/db.js';
import { getSetupToken } from './lib/setup-token.js';
import { startSessionCleanup, stopSessionCleanup } from './lib/session-cleanup.js';
import { startActivityLogRetention, stopActivityLogRetention } from './lib/activity-log.js';
import { loadPlugins } from './lib/plugins/loader.js';
import { loadServerScripts, serverScriptsDir } from './lib/server-scripts.js';
import { onRestartRequest } from './lib/plugins/lifecycle.js';
import { pluginsDir } from './lib/plugins/paths.js';
import { loadedIds, recordPluginError, setPluginLogger } from './lib/plugins/runtime.js';

/** The exit code of a restart that was asked for. The container or process manager starts the server again */
export const RESTART_EXIT_CODE = 75;

/** `tsx watch` does not start a process again that ended, but it does when a file changes */
function touchForDevelopment(): void {
  if (env.NODE_ENV !== 'development') return;
  const now = new Date();
  setTimeout(() => fs.utimesSync(fileURLToPath(new URL('./index.ts', import.meta.url)), now, now), 500);
}

/**
 * Graceful shutdown handler
 */
async function gracefulShutdown(server: FastifyInstance, reason: string, exitCode = 0): Promise<void> {
  server.log.info(`${reason}. Shutting down gracefully...`);

  try {
    stopSessionCleanup();
    stopActivityLogRetention();
    touchForDevelopment();
    await server.close();
    closeDatabase();
    server.log.info('Server closed successfully');
    setTimeout(() => process.exit(exitCode), env.NODE_ENV === 'development' && exitCode ? 1000 : 0);
  } catch (err) {
    server.log.error(err, 'Error during shutdown');
    process.exit(1);
  }
}

/**
 * An error nobody caught, thrown by code of a plugin after it started, counts against the plugin
 * instead of ending the server. Anything else ends it, as always
 */
function watchPluginCrashes(server: FastifyInstance): void {
  const handle = (error: unknown) => {
    const stack = error instanceof Error ? error.stack ?? '' : '';
    const id = loadedIds().find((plugin) =>
      stack.includes(`${pluginsDir()}/${plugin}/`) || stack.includes(`${serverScriptsDir()}/${plugin}.mjs`));
    if (!id) {
      server.log.fatal(error, 'Uncaught error');
      process.exit(1);
    }
    server.log.error(error, `Uncaught error of the plugin "${id}"`);
    void recordPluginError(id, error);
  };
  process.on('uncaughtException', handle);
  process.on('unhandledRejection', handle);
}

/**
 * Start the server
 */
export async function start(): Promise<void> {
  const server = await buildApp();
  const log = {
    info: (message: string) => server.log.info(message),
    warn: (message: string) => server.log.warn(message),
    error: (message: string) => server.log.error(message),
  };
  setPluginLogger(log);

  // Handle shutdown signals
  process.on('SIGTERM', () => gracefulShutdown(server, 'Received SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown(server, 'Received SIGINT'));

  try {
    // Initialize database
    server.log.info('Initializing database...');
    await initializeDatabase(log);
    server.log.info(`Database connected: ${env.DATABASE_URL}`);

    if ((await loadPlugins()).restart) {
      server.log.warn('A plugin failed. Restarting to restore the backup');
      await gracefulShutdown(server, 'Restart', RESTART_EXIT_CODE);
      return;
    }
    watchPluginCrashes(server);
    await loadServerScripts();
    // After the answer that asked for it was sent
    onRestartRequest(() => setTimeout(() => void gracefulShutdown(server, 'Restart for a plugin change', RESTART_EXIT_CODE), 300));

    // Start listening
    await server.listen({
      port: env.PORT,
      host: '0.0.0.0',
    });

    // Start session cleanup cron after server is listening
    startSessionCleanup(server.log);
    startActivityLogRetention(server.log);

    server.log.info(`🚀 PagePress API v${APP_VERSION} running on port ${env.PORT}`);
    server.log.info(`📊 Environment: ${env.NODE_ENV}`);

    if (await db.$count(users) === 0) {
      server.log.info(`🔑 No account yet. Open /pp-admin/setup and enter this setup token: ${getSetupToken()}`);
    }

  } catch (err) {
    server.log.error(err);
    process.exit(1);
  }
}
