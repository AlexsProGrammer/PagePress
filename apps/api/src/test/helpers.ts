// Helpers for route tests. Requests go through app.inject(), so no port is opened.

import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'crypto';
import type { UserRole } from '@pagepress/types';
import { buildApp } from '../app.js';
import { db, initializeDatabase } from '../lib/db.js';
import { users } from '../lib/schema.js';
import { hashPassword } from '../lib/password.js';
import { SESSION_COOKIE_NAME } from '../middleware/auth.js';

export const TEST_PASSWORD = 'Test-Password-1';

/**
 * Initialize the test database and build a ready app
 */
export async function createTestApp(): Promise<FastifyInstance> {
  await initializeDatabase();
  const app = await buildApp();
  await app.ready();
  return app;
}

export interface TestUser {
  id: string;
  username: string;
  email: string;
  role: UserRole;
}

/**
 * Insert a user with the given role directly into the database
 */
export async function createUser(role: UserRole = 'editor'): Promise<TestUser> {
  const id = randomUUID();
  const username = `${role}-${id.slice(0, 8)}`;
  const email = `${username}@example.test`;

  await db.insert(users).values({
    id,
    username,
    email,
    passwordHash: await hashPassword(TEST_PASSWORD),
    role,
  });

  return { id, username, email, role };
}

export interface TestSession {
  user: TestUser;
  /** Pass as `cookies` to app.inject() */
  cookies: Record<string, string>;
}

/**
 * Create a user with the given role and log in through the real login route
 */
export async function loginAs(app: FastifyInstance, role: UserRole = 'editor'): Promise<TestSession> {
  return logIn(app, await createUser(role));
}

/**
 * Log an existing user in, for a new session
 */
export async function logIn(app: FastifyInstance, user: TestUser): Promise<TestSession> {
  const response = await app.inject({
    method: 'POST',
    url: '/pp-admin/api/auth/login',
    payload: { identifier: user.username, password: TEST_PASSWORD },
  });

  const cookie = response.cookies.find((c) => c.name === SESSION_COOKIE_NAME);
  if (!cookie) {
    throw new Error(`Login failed with ${response.statusCode}: ${response.body}`);
  }

  return { user, cookies: { [SESSION_COOKIE_NAME]: cookie.value } };
}
