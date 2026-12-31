// PagePress v0.0.37 - 2026-12-30
// Resets of the site. Each reset makes a backup first: if the backup fails, nothing is reset.
// The database changes run as one batch, and files are removed only after the batch succeeded.
// The preview and the reset use the same plan, so the numbers shown are the ones that are deleted

import * as path from 'path';
import { and, count, eq, inArray, ne, notInArray } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { z } from 'zod';
import { db } from './db.js';
import {
  emailLog, formSubmissions, globalElements, globalElementRevisions, invites, jobs, media, mediaFolders, menuItems, menus, notFoundPaths, contentTypes, entries, entryIndex, entryRelations, entryRevisions, entryTerms, taxonomies, pageRevisions, pageSettings,
  pages, redirects, roles, scripts, sectionTemplates, sessions, siteSettings, styleClasses, themeSettings, users, memberGroups, members, memberTokens
} from './schema.js';
import { AppError } from './errors.js';
import { createBackup, listFiles, type BackupPaths, type BackupSummary } from './backup.js';
import { refreshMediaCache } from './media-library.js';
import { removeFiles } from './media-files.js';
import { clearSettingsCache } from './settings-service.js';
import { seedDatabase } from './seed.js';
import { runBatch, syncAddresses } from './page-paths.js';

export const RESET_SCOPES = ['pages', 'media', 'content', 'factory'] as const;
export type ResetScope = (typeof RESET_SCOPES)[number];
export const resetScopeSchema = z.enum(RESET_SCOPES);

/** The text of each reset. The table in plan 18 is the source for what is deleted and what is kept */
export const RESET_TEXT: Record<ResetScope, { title: string; description: string; keeps: string[] }> = {
  pages: {
    title: 'Reset pages',
    description: 'Deletes all pages and posts, their revisions, and all redirects and missing addresses.',
    keeps: ['Templates', 'Media', 'Global elements', 'Settings and theme', 'Users'],
  },
  media: {
    title: 'Reset media',
    description: 'Deletes every file in the library, the folders and the image versions. Pages keep their links, so an image that a page uses may be missing until it is replaced.',
    keeps: ['Pages and posts', 'Templates', 'Settings and theme', 'Users'],
  },
  content: {
    title: 'Reset content',
    description: 'Deletes pages, posts, templates, global elements, section templates, classes, media, fonts, scripts, menus, redirects, the theme and the settings. The defaults are created again.',
    keeps: ['Users and roles', 'Invites', 'Activity log'],
  },
  factory: {
    title: 'Factory reset',
    description: 'Deletes all content, the form messages, every other user, their sessions and invites, and the custom roles you do not use. Your account and your session are kept.',
    keeps: ['Your account', 'System roles', 'Your custom role', 'Activity log'],
  },
};

export interface ResetItem {
  label: string;
  count: number;
}

export interface ResetPlan {
  scope: ResetScope;
  items: ResetItem[];
  /** Full paths of the files to remove once the database is changed */
  files: string[];
  statements: BatchItem<'sqlite'>[];
}

export interface ResetOutcome {
  scope: ResetScope;
  items: ResetItem[];
  files: number;
  backup: BackupSummary;
}

/** A reset that is already running. Only one runs at a time */
let running = false;

/** The content types a reset removes, as statements. Order matters: rows that refer to others go first */
function contentStatements(): BatchItem<'sqlite'>[] {
  return [
    db.delete(pageRevisions),
    db.delete(pageSettings),
    db.delete(pages),
    db.delete(redirects),
    db.delete(notFoundPaths),
    db.delete(media),
    db.delete(mediaFolders),
    // Content types made by hand go with their entries. Posts stay as a type
    ...entryStatements(),
    db.delete(taxonomies),
    db.delete(contentTypes).where(eq(contentTypes.source, 'user')),
    db.delete(globalElementRevisions),
    db.delete(globalElements),
    db.delete(sectionTemplates),
    db.delete(styleClasses),
    db.delete(themeSettings),
    db.delete(siteSettings),
    db.delete(scripts),
    db.delete(menuItems),
    db.delete(menus),
  ];
}

/** Every entry with what belongs to it */
const entryStatements = () => [
  db.delete(entryIndex), db.delete(entryRelations), db.delete(entryTerms), db.delete(entryRevisions), db.delete(entries),
];

/**
 * What a reset of this scope deletes, with the counts, the files and the statements.
 * The actor is the super admin who asks: their account is kept in the factory reset
 */
export async function planReset(scope: ResetScope, actorId: string, paths: BackupPaths): Promise<ResetPlan> {
  const privateFiles = await listFiles(paths.privateUploadsDir);
  const mediaFiles = [...await listFiles(paths.uploadsDir), ...privateFiles];
  const fontFiles = await listFiles(paths.fontsDir);
  const uploadPaths = mediaFiles.map((f) => path.join(privateFiles.includes(f) ? paths.privateUploadsDir : paths.uploadsDir, f));
  const fontPaths = fontFiles.map((f) => path.join(paths.fontsDir, f));

  const pageCount = (types: Array<'page' | 'template'>) => db.select({ n: count() }).from(pages).where(inArray(pages.type, types));
  const [[pageRow], [templateRow], [revisionRow], redirectCount, notFoundCount, mediaCount, folderCount, sectionCount,
    globalCount, classCount, scriptCount, menuCount] = await Promise.all([
    pageCount(['page']),
    pageCount(['template']),
    db.select({ n: count() }).from(pageRevisions),
    db.$count(redirects),
    db.$count(notFoundPaths),
    db.$count(media),
    db.$count(mediaFolders),
    db.$count(sectionTemplates),
    db.$count(globalElements),
    db.$count(styleClasses),
    db.$count(scripts),
    db.$count(menus),
  ]);

  const entryCount = await db.$count(entries);
  const pagesItems: ResetItem[] = [
    { label: 'Pages and posts', count: (pageRow?.n ?? 0) + entryCount },
    { label: 'Revisions', count: (revisionRow?.n ?? 0) + await db.$count(entryRevisions) },
    { label: 'Redirects', count: redirectCount },
    { label: 'Missing addresses', count: notFoundCount },
  ];
  const mediaItems: ResetItem[] = [
    { label: 'Media entries', count: mediaCount },
    { label: 'Folders', count: folderCount },
    { label: 'Files', count: mediaFiles.length },
  ];

  if (scope === 'pages') {
    const statements = [
      ...entryStatements(),
      db.delete(pageRevisions).where(inArray(pageRevisions.pageId, db.select({ id: pages.id }).from(pages).where(ne(pages.type, 'template')))),
      db.delete(pages).where(ne(pages.type, 'template')),
      db.delete(redirects),
      db.delete(notFoundPaths),
    ];
    return { scope, items: pagesItems, files: [], statements };
  }

  if (scope === 'media') {
    return {
      scope,
      items: mediaItems,
      files: uploadPaths,
      statements: [db.delete(media), db.delete(mediaFolders)],
    };
  }

  const templateItems: ResetItem[] = [
    { label: 'Templates', count: templateRow?.n ?? 0 },
    { label: 'Section templates', count: sectionCount },
    { label: 'Global elements', count: globalCount },
    { label: 'Style classes', count: classCount },
    { label: 'Fonts', count: fontFiles.length },
    { label: 'Scripts', count: scriptCount },
    { label: 'Menus', count: menuCount },
  ];
  const contentItems = [...pagesItems, ...mediaItems, ...templateItems];
  const contentFiles = [...uploadPaths, ...fontPaths];

  if (scope === 'content') {
    return { scope, items: contentItems, files: contentFiles, statements: contentStatements() };
  }

  // Factory: the other users go, with their sessions and invites. Custom roles stay only when the actor uses them
  const [actor] = await db.select({ roleId: users.roleId }).from(users).where(eq(users.id, actorId));
  const [otherUsers] = await db.select({ n: count() }).from(users).where(ne(users.id, actorId));
  const [inviteRow] = await db.select({ n: count() }).from(invites);
  const keptRoles = actor?.roleId ? [actor.roleId] : [];
  const [customRoles] = await db.select({ n: count() }).from(roles).where(and(
    eq(roles.isSystem, false),
    keptRoles.length > 0 ? notInArray(roles.id, keptRoles) : undefined,
  ));

  const statements = [
    ...contentStatements(),
    db.delete(formSubmissions),
    db.delete(memberTokens),
    db.delete(members),
    db.delete(memberGroups),
    db.delete(invites),
    db.delete(sessions).where(ne(sessions.userId, actorId)),
    db.delete(users).where(ne(users.id, actorId)),
    db.delete(jobs),
    db.delete(emailLog),
    db.delete(roles).where(and(
      eq(roles.isSystem, false),
      keptRoles.length > 0 ? notInArray(roles.id, keptRoles) : undefined,
    )),
  ];
  return {
    scope,
    items: [
      ...contentItems,
      { label: 'Other users', count: otherUsers?.n ?? 0 },
      { label: 'Invites', count: inviteRow?.n ?? 0 },
      { label: 'Custom roles', count: customRoles?.n ?? 0 },
      { label: 'Form messages', count: await db.$count(formSubmissions) },
    ],
    files: [...contentFiles, ...(await listFiles(paths.formUploadsDir)).map((f) => path.join(paths.formUploadsDir, f))],
    statements,
  };
}

/**
 * Back up, change the database in one batch, make the defaults again, then remove the files.
 * Throws before anything is changed when the backup fails
 */
export async function runReset(scope: ResetScope, actorId: string, paths: BackupPaths): Promise<ResetOutcome> {
  if (running) throw new AppError(409, 'RESET_RUNNING', 'A reset is already running. Wait for it to finish');
  running = true;

  try {
    let backup: BackupSummary;
    try {
      backup = await createBackup(paths);
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'unknown error';
      throw new AppError(500, 'BACKUP_FAILED', `The backup failed, so nothing was reset. ${reason}`);
    }

    const plan = await planReset(scope, actorId, paths);
    if (plan.statements.length > 0) await runBatch(plan.statements);

    // The defaults: the system roles, the theme and the homepage. Users must still exist for the homepage
    await seedDatabase(db);
    // The addresses of the new homepage and of anything left are stored, as after a publish
    await syncAddresses();
    clearSettingsCache();
    await refreshMediaCache();

    // Files go last. A file that is already gone is not an error
    await removeFiles(plan.files);

    return { scope, items: plan.items, files: plan.files.length, backup };
  } finally {
    running = false;
  }
}
