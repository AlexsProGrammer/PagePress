// PagePress v0.0.25 - 2026-12-30
// How the schema was created before migrations (versions up to 0.0.24). It runs once, for a
// database that has tables but no migration record, to bring it to the baseline.
//
// FROZEN: do not change this file. Schema changes are migrations (see schema.ts).

import type { Client } from '@libsql/client';

async function isBrokenInvitesTable(client: Client): Promise<boolean> {
  const columns = await client.execute(`SELECT name FROM pragma_table_info('invites')`);
  return columns.rows.length > 0 && !columns.rows.some((row) => row.name === 'token');
}

export async function bootstrapLegacyDatabase(client: Client): Promise<void> {
  // Create users table
  await client.execute(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT DEFAULT 'editor' NOT NULL,
      failed_login_attempts INTEGER DEFAULT 0 NOT NULL,
      locked_at INTEGER,
      created_at INTEGER DEFAULT (unixepoch()) NOT NULL,
      updated_at INTEGER DEFAULT (unixepoch()) NOT NULL
    )
  `);

  // Add new columns to existing users table (safe migration)
  await client.execute(`ALTER TABLE users ADD COLUMN failed_login_attempts INTEGER DEFAULT 0 NOT NULL`).catch(() => {});
  await client.execute(`ALTER TABLE users ADD COLUMN locked_at INTEGER`).catch(() => {});

  // Create sessions table
  await client.execute(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_agent TEXT,
      ip_address TEXT,
      expires_at INTEGER NOT NULL,
      created_at INTEGER DEFAULT (unixepoch()) NOT NULL
    )
  `);

  // Add new columns to existing sessions table (safe migration)
  await client.execute(`ALTER TABLE sessions ADD COLUMN user_agent TEXT`).catch(() => {});
  await client.execute(`ALTER TABLE sessions ADD COLUMN ip_address TEXT`).catch(() => {});

  // Create index on sessions for faster lookups
  await client.execute(`
    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id)
  `);

  await client.execute(`
    CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at)
  `);

  // Create pages table
  await client.execute(`
    CREATE TABLE IF NOT EXISTS pages (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      content_json TEXT,
      published INTEGER DEFAULT 0 NOT NULL,
      type TEXT DEFAULT 'page' NOT NULL,
      author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER DEFAULT (unixepoch()) NOT NULL,
      updated_at INTEGER DEFAULT (unixepoch()) NOT NULL
    )
  `);

  // Create index on pages for slug lookups
  await client.execute(`
    CREATE INDEX IF NOT EXISTS idx_pages_slug ON pages(slug)
  `);

  await client.execute(`
    CREATE INDEX IF NOT EXISTS idx_pages_type ON pages(type)
  `);

  await client.execute(`
    CREATE INDEX IF NOT EXISTS idx_pages_published ON pages(published)
  `);

  // Create media table
  await client.execute(`
    CREATE TABLE IF NOT EXISTS media (
      id TEXT PRIMARY KEY,
      filename TEXT NOT NULL,
      original_name TEXT NOT NULL,
      url TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size INTEGER NOT NULL,
      alt_text TEXT,
      uploaded_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER DEFAULT (unixepoch()) NOT NULL
    )
  `);

  // Create index on media for faster lookups
  await client.execute(`
    CREATE INDEX IF NOT EXISTS idx_media_uploaded_by ON media(uploaded_by)
  `);

  await client.execute(`
    CREATE INDEX IF NOT EXISTS idx_media_created_at ON media(created_at)
  `);

  // Create index on pages.created_at
  await client.execute(`
    CREATE INDEX IF NOT EXISTS idx_pages_created_at ON pages(created_at)
  `);

  // Create site_settings table
  await client.execute(`
    CREATE TABLE IF NOT EXISTS site_settings (
      key TEXT PRIMARY KEY,
      value TEXT,
      updated_at INTEGER DEFAULT (unixepoch()) NOT NULL
    )
  `);

  // Create theme_settings table for global theme configuration
  await client.execute(`
    CREATE TABLE IF NOT EXISTS theme_settings (
      id TEXT PRIMARY KEY DEFAULT 'default',
      settings TEXT,
      updated_at INTEGER DEFAULT (unixepoch()) NOT NULL
    )
  `);

  // Create page_settings table for per-page SEO and custom settings
  await client.execute(`
    CREATE TABLE IF NOT EXISTS page_settings (
      page_id TEXT PRIMARY KEY REFERENCES pages(id) ON DELETE CASCADE,
      settings TEXT,
      updated_at INTEGER DEFAULT (unixepoch()) NOT NULL
    )
  `);

  // Phase 10: Add template columns to pages table (safe migration)
  await client.execute(`ALTER TABLE pages ADD COLUMN template_type TEXT`).catch(() => {});
  await client.execute(`ALTER TABLE pages ADD COLUMN header_template_id TEXT`).catch(() => {});
  await client.execute(`ALTER TABLE pages ADD COLUMN footer_template_id TEXT`).catch(() => {});

  // Phase 12: Add is_homepage column to pages table (safe migration)
  await client.execute(`ALTER TABLE pages ADD COLUMN is_homepage INTEGER DEFAULT 0 NOT NULL`).catch(() => {});

  // Phase 10: Create section_templates table for reusable saved blocks
  await client.execute(`
    CREATE TABLE IF NOT EXISTS section_templates (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      category TEXT DEFAULT 'other' NOT NULL,
      content_json TEXT NOT NULL,
      thumbnail TEXT,
      created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER DEFAULT (unixepoch()) NOT NULL,
      updated_at INTEGER DEFAULT (unixepoch()) NOT NULL
    )
  `);

  await client.execute(`
    CREATE INDEX IF NOT EXISTS idx_section_templates_category ON section_templates(category)
  `);

  await client.execute(`
    CREATE INDEX IF NOT EXISTS idx_section_templates_created_at ON section_templates(created_at)
  `);

  // Phase 10: Create global_elements table for synced elements
  await client.execute(`
    CREATE TABLE IF NOT EXISTS global_elements (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      content_json TEXT NOT NULL,
      created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER DEFAULT (unixepoch()) NOT NULL,
      updated_at INTEGER DEFAULT (unixepoch()) NOT NULL
    )
  `);

  // Phase 10: Create index on pages for template type lookups
  await client.execute(`
    CREATE INDEX IF NOT EXISTS idx_pages_template_type ON pages(template_type)
  `);

  // Phase 13: Create roles table
  await client.execute(`
    CREATE TABLE IF NOT EXISTS roles (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      description TEXT,
      permissions TEXT NOT NULL DEFAULT '{}',
      is_system INTEGER DEFAULT 0 NOT NULL,
      created_at INTEGER DEFAULT (unixepoch()) NOT NULL,
      updated_at INTEGER DEFAULT (unixepoch()) NOT NULL
    )
  `);

  // Phase 13: Add new columns to users table (safe migration)
  await client.execute(`ALTER TABLE users ADD COLUMN role_id TEXT REFERENCES roles(id) ON DELETE SET NULL`).catch(() => {});
  await client.execute(`ALTER TABLE users ADD COLUMN avatar_url TEXT`).catch(() => {});

  // Phase 13: Create invites table
  if (await isBrokenInvitesTable(client)) {
    throw new Error(
      'The "invites" table has no "token" column, so it cannot be upgraded. Nothing was deleted. ' +
        'If you do not need the open invites, run "DROP TABLE invites" on the database and start again.',
    );
  }

  await client.execute(`
    CREATE TABLE IF NOT EXISTS invites (
      id TEXT PRIMARY KEY,
      token TEXT NOT NULL UNIQUE,
      email TEXT,
      role TEXT DEFAULT 'editor' NOT NULL,
      used_at INTEGER,
      used_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL,
      created_at INTEGER DEFAULT (unixepoch()) NOT NULL
    )
  `);

  await client.execute(`ALTER TABLE invites ADD COLUMN role_id TEXT REFERENCES roles(id) ON DELETE SET NULL`).catch(() => {});

  await client.execute(`
    CREATE INDEX IF NOT EXISTS idx_invites_token ON invites(token)
  `);

  // Phase 13: Create activity_logs table
  await client.execute(`
    CREATE TABLE IF NOT EXISTS activity_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      username TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT,
      entity_id TEXT,
      entity_name TEXT,
      details TEXT,
      ip_address TEXT,
      created_at INTEGER DEFAULT (unixepoch()) NOT NULL
    )
  `);

  await client.execute(`
    CREATE INDEX IF NOT EXISTS idx_activity_logs_user_id ON activity_logs(user_id)
  `);

  await client.execute(`
    CREATE INDEX IF NOT EXISTS idx_activity_logs_created_at ON activity_logs(created_at)
  `);

  await client.execute(`
    CREATE INDEX IF NOT EXISTS idx_activity_logs_action ON activity_logs(action)
  `);
}
