// PagePress v0.0.25 - 2026-12-30
// Default data. Runs at every start, after the migrations, and changes nothing that is already there

import { randomUUID } from 'crypto';
import { eq, sql } from 'drizzle-orm';
import { SYSTEM_ROLES } from '@pagepress/types';
import type { DatabaseInstance } from './db.js';
import { pages, roles, themeSettings, users } from './schema.js';

export async function seedDatabase(db: DatabaseInstance): Promise<void> {
  // System roles come from code; custom roles are only converted to the current names
  await syncSystemRoles(db);
  await renameOldPermissions(db);
  await db.insert(themeSettings).values({ id: 'default', settings: getDefaultThemeSettings() }).onConflictDoNothing();
  await createDefaultHomePage(db);
}

/**
 * Write the system roles (admin, editor, viewer) as defined in code
 */
async function syncSystemRoles(db: DatabaseInstance): Promise<void> {
  for (const role of SYSTEM_ROLES) {
    const permissions = Object.fromEntries(role.permissions.map((p) => [p, true]));
    const values = { name: role.name, description: role.description, permissions, isSystem: true };

    await db.insert(roles)
      .values({ id: role.id, ...values })
      .onConflictDoUpdate({
        target: roles.id,
        set: { ...values, updatedAt: new Date() },
        // Only when the definition changed, so that a restart writes nothing
        setWhere: sql`${roles.name} IS NOT excluded.name OR ${roles.description} IS NOT excluded.description
          OR ${roles.permissions} IS NOT excluded.permissions OR ${roles.isSystem} IS NOT excluded.is_system`,
      });
  }
}

/**
 * The Roles page used to save `media.upload`; the permission is called `media.create`
 */
async function renameOldPermissions(db: DatabaseInstance): Promise<void> {
  const custom = await db.select().from(roles).where(eq(roles.isSystem, false));

  for (const role of custom) {
    if (!('media.upload' in role.permissions)) continue;
    const { 'media.upload': upload, ...permissions } = role.permissions;
    permissions['media.create'] = Boolean(upload || permissions['media.create']);
    await db.update(roles).set({ permissions }).where(eq(roles.id, role.id));
  }
}

/** The builder stores styles as flat props. Text and Heading show `htmlContent` when it is set */
export function getDefaultHomePageContent(): Record<string, unknown> {
  const element = (name: string, props: Record<string, unknown>) => ({
    type: { resolvedName: name },
    isCanvas: false,
    props,
    displayName: name,
    custom: {},
    hidden: false,
    nodes: [],
    linkedNodes: {},
    parent: 'ROOT',
  });

  const title = 'Welcome to PagePress';
  const intro = 'This is your homepage. Edit it in the page builder to add your own content.';

  return {
    ROOT: {
      type: { resolvedName: 'Container' },
      isCanvas: true,
      props: { padding: 40, paddingTop: 80, paddingBottom: 80, gap: 24 },
      displayName: 'Container',
      custom: {},
      hidden: false,
      nodes: ['heading1', 'text1'],
      linkedNodes: {},
    },
    heading1: element('Heading', {
      text: title,
      htmlContent: title,
      level: 1,
      fontSize: 48,
      fontSizeModified: true,
      fontWeight: 'bold',
      textAlign: 'center',
    }),
    text1: element('Text', {
      text: intro,
      htmlContent: `<p>${intro}</p>`,
      fontSize: 18,
      textAlign: 'center',
      color: '#64748b',
      lineHeight: 1.6,
    }),
  };
}

/**
 * Statement that creates the home page, for use in a batch. It does nothing if there is a
 * homepage or a page with the slug "home", or if the author does not exist.
 */
export function defaultHomePageInsert(db: DatabaseInstance, authorId: string) {
  return db.run(sql`INSERT INTO ${pages}
      (id, title, slug, content_json, published, is_homepage, type, author_id, published_at)
    SELECT ${randomUUID()}, 'Home', 'home', ${sql.param(getDefaultHomePageContent(), pages.contentJson)},
      1, 1, 'page', ${authorId}, unixepoch()
    WHERE EXISTS (SELECT 1 FROM ${users} WHERE id = ${authorId})
      AND NOT EXISTS (SELECT 1 FROM ${pages} WHERE is_homepage = 1 OR slug = 'home')`);
}

/**
 * Make sure there is a homepage. Does nothing until the first user exists.
 */
export async function createDefaultHomePage(db: DatabaseInstance): Promise<void> {
  const [homepage] = await db.select({ id: pages.id }).from(pages).where(eq(pages.isHomepage, true)).limit(1);
  if (homepage) return;

  // A page with the slug "home" becomes the homepage
  const [home] = await db.select({ id: pages.id }).from(pages).where(eq(pages.slug, 'home')).limit(1);
  if (home) {
    await db.update(pages).set({ isHomepage: true, published: true, publishedAt: new Date(), updatedAt: new Date() }).where(eq(pages.id, home.id));
    return;
  }

  const [author] = await db.select({ id: users.id }).from(users).orderBy(users.createdAt).limit(1);
  if (author) await defaultHomePageInsert(db, author.id);
}

/**
 * Get default theme settings structure
 */
function getDefaultThemeSettings(): Record<string, unknown> {
  return {
    colors: [
      { id: 'primary', name: 'Primary', value: '#3b82f6', category: 'primary' },
      { id: 'secondary', name: 'Secondary', value: '#64748b', category: 'secondary' },
      { id: 'accent', name: 'Accent', value: '#8b5cf6', category: 'accent' },
      { id: 'background', name: 'Background', value: '#ffffff', category: 'neutral' },
      { id: 'foreground', name: 'Foreground', value: '#0f172a', category: 'neutral' },
    ],
    typography: {
      fontFamily: { heading: 'system-ui', body: 'system-ui' },
      baseFontSize: 16,
      headingSizes: {
        h1: { desktop: '3rem' },
        h2: { desktop: '2.25rem' },
        h3: { desktop: '1.875rem' },
        h4: { desktop: '1.5rem' },
        h5: { desktop: '1.25rem' },
        h6: { desktop: '1rem' },
      },
      bodyLineHeight: 1.6,
      headingLineHeight: 1.2,
    },
    elements: {
      button: { padding: '12px 24px', borderRadius: '6px', fontSize: '14px' },
      link: { color: '#3b82f6', hoverColor: '#2563eb', textDecoration: 'none' },
      container: { maxWidth: '1280px', padding: '16px' },
      form: { inputPadding: '8px 12px', inputBorderRadius: '4px', inputBorderColor: '#e5e7eb' },
    },
    breakpoints: [
      { id: 'desktop', label: 'Desktop', maxWidth: null, minWidth: 993 },
      { id: 'tablet', label: 'Tablet', maxWidth: 992, minWidth: 769 },
      { id: 'mobile', label: 'Mobile', maxWidth: 768, minWidth: 480 },
      { id: 'mobilePortrait', label: 'Mobile Portrait', maxWidth: 479, minWidth: 0 },
    ],
    spacing: {
      base: 4,
      scale: [0.25, 0.5, 1, 1.5, 2, 3, 4, 6, 8, 12, 16],
    },
  };
}
