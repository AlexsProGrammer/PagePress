// PagePress v0.0.39 - 2026-12-31
// Process entry point: initializes the database, listens and handles signals

import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.js';
import { APP_VERSION } from './lib/version.js';
import { env } from './lib/env.js';
import { db, initializeDatabase, closeDatabase, users } from './lib/db.js';
import { getSetupToken } from './lib/setup-token.js';
import { startSessionCleanup, stopSessionCleanup } from './lib/session-cleanup.js';
import { startActivityLogRetention, stopActivityLogRetention } from './lib/activity-log.js';

/**
 * Graceful shutdown handler
 */
async function gracefulShutdown(server: FastifyInstance, signal: string): Promise<void> {
  server.log.info(`Received ${signal}. Shutting down gracefully...`);

  try {
    stopSessionCleanup();
    stopActivityLogRetention();
    await server.close();
    closeDatabase();
    server.log.info('Server closed successfully');
    process.exit(0);
  } catch (err) {
    server.log.error(err, 'Error during shutdown');
    process.exit(1);
  }
}

/**
 * Start the server
 */
async function start(): Promise<void> {
  const server = await buildApp();

  // Handle shutdown signals
  process.on('SIGTERM', () => gracefulShutdown(server, 'SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown(server, 'SIGINT'));

  try {
    // Initialize database
    server.log.info('Initializing database...');
    await initializeDatabase({
      info: (message) => server.log.info(message),
      warn: (message) => server.log.warn(message),
    });
    server.log.info(`Database connected: ${env.DATABASE_URL}`);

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

// Start the server
start().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
