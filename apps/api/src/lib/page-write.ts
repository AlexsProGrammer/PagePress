// Creating and changing a page. The admin and the public API use the same code, so the same rules

import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'crypto';
import { db } from './db.js';
import { pages, pageRevisions } from './schema.js';
import { generateUniqueSlug, isValidSlug, isSlugUnique } from './slug.js';
import { badRequest, conflict } from './errors.js';
import { assertPermissions } from './permissions.js';
import { guardContent } from './code-guard.js';
import { assertValidTree } from './content-tree.js';
import { beforeSavePage, emitPageSaved, getPage, publishPage, unpublishPage, workingContent } from './page-service.js';
import { hooks } from './hooks.js';
import { assertParent, loadAddressRows, planAddresses, runBatch, type AddressRow, syncAddresses } from './page-paths.js';
import { audit } from './activity-log.js';

/**
 * Page type enum values - Fixed: unified with frontend types
 */
const pageTypes = ['page', 'template'] as const;

const HOMEPAGE_NEEDS_PAGE = 'Only a page can be the homepage';
const HOMEPAGE_NEEDS_PUBLISHED = 'Only a published page can be the homepage. Publish the page first';

/**
 * Create page request schema
 */
export const createPageSchema = z.strictObject({
  title: z.string().min(1).max(255),
  slug: z.string().min(1).max(255).optional(),
  contentJson: z.record(z.string(), z.unknown()).optional(),
  published: z.boolean().optional().default(false),
  type: z.enum(pageTypes).optional().default('page'),
  isHomepage: z.boolean().optional().default(false),
  /** The page above this one. Only pages can have one */
  parentId: z.string().min(1).max(100).nullable().optional(),
});

/**
 * Update page request schema
 */
export const updatePageSchema = z.strictObject({
  title: z.string().min(1).max(255).optional(),
  slug: z.string().min(1).max(255).optional(),
  published: z.boolean().optional(),
  type: z.enum(pageTypes).optional(),
  isHomepage: z.boolean().optional(),
  parentId: z.string().min(1).max(100).nullable().optional(),
});

export async function createPageFrom(request: FastifyRequest, body: z.output<typeof createPageSchema>) {
    const { slug: requestedSlug, contentJson, published, type, isHomepage, parentId } = body;
    let { title } = body;
    const user = request.user!;
    if (type === 'template') assertPermissions(user, 'templates.create');
    if (published || isHomepage) assertPermissions(user, 'pages.publish');
    if (isHomepage && type !== 'page') throw badRequest(HOMEPAGE_NEEDS_PAGE);
    if (isHomepage && !published) throw badRequest(HOMEPAGE_NEEDS_PUBLISHED);
    if (parentId && type !== 'page') throw badRequest('Only a page can be below another page');

    assertValidTree(contentJson ?? {});
    let content = guardContent(user, null, contentJson ?? {});
    ({ title, contentJson: content } = await beforeSavePage(
      { title, contentJson: content }, { pageId: null, type, user, reason: 'create' },
    ));

    // Generate or validate slug
    let slug: string;
    if (requestedSlug) {
      if (!isValidSlug(requestedSlug)) {
        throw badRequest('Invalid slug format. Use lowercase letters, numbers, and hyphens only.');
      }
      const isUnique = await isSlugUnique(requestedSlug);
      if (!isUnique) {
        throw conflict('Slug already in use');
      }
      slug = requestedSlug;
    } else {
      slug = await generateUniqueSlug(title);
    }

    const pageId = randomUUID();
    const now = new Date();
    const parent = parentId ?? null;

    const rows = await loadAddressRows();
    assertParent(rows, pageId, parent);
    const newRow: AddressRow = { id: pageId, slug, parentId: parent, type, published, path: null };
    const plan = await planAddresses([...rows, newRow]);

    const insert = db.insert(pages).values({
      id: pageId,
      title,
      slug,
      parentId: parent,
      contentJson: content,
      published,
      isHomepage,
      type,
      publishedAt: published ? now : null,
      authorId: user.id,
      createdAt: now,
      updatedAt: now,
    });
    // One batch, so that a failed insert does not leave the site without a homepage
    if (isHomepage) {
      await runBatch([
        db.update(pages).set({ isHomepage: false, updatedAt: now }).where(eq(pages.isHomepage, true)),
        insert,
        ...plan.statements,
      ]);
    } else {
      await runBatch([insert, ...plan.statements]);
    }
    // The translations of the homepage follow it
    if (isHomepage) await syncAddresses();
    if (published) {
      await db.insert(pageRevisions).values({
        id: randomUUID(), pageId, contentJson: content, title, kind: 'publish', createdBy: user.id, createdAt: now,
      });
    }

    await audit(request, `${type === 'template' ? 'template' : 'page'}.create`, { type: type === 'template' ? 'template' : 'page', id: pageId, name: title }, { pageType: type });
    await emitPageSaved(pageId, user, 'create');
    if (published) await hooks.actions.emit('page.published', { page: await getPage(pageId), user, ip: request.ip });

    return {
          id: pageId, title, slug, path: plan.changes.find((change) => change.id === pageId)?.to ?? null,
          parentId: parent,
          contentJson: content,
          published, isHomepage, type,
          authorId: user.id,
          createdAt: now, updatedAt: now,
    };
}

export async function updatePageFrom(request: FastifyRequest, id: string, body: z.output<typeof updatePageSchema>) {
    const { slug: requestedSlug, published, type, isHomepage, parentId } = body;
    let { title } = body;

    // Check if page exists
    const current = await getPage(id);
    if (current.type === 'template' || type === 'template') {
      assertPermissions(request.user!, 'templates.update');
    }
    // Sending the value a page already has is not publishing
    const publishedChanges = published !== undefined && published !== current.published;
    if (publishedChanges || (isHomepage !== undefined && isHomepage !== current.isHomepage)) {
      assertPermissions(request.user!, 'pages.publish');
    }

    // Validate slug if provided
    if (requestedSlug) {
      if (!isValidSlug(requestedSlug)) {
        throw badRequest('Invalid slug format. Use lowercase letters, numbers, and hyphens only.');
      }
      const isUnique = await isSlugUnique(requestedSlug, id);
      if (!isUnique) {
        throw conflict('Slug already in use');
      }
    }

    // The state the page will have. Publishing happens below, but the address depends on it already
    const nextType = type ?? current.type;
    const nextPublished = published ?? current.published;
    const nextIsHomepage = isHomepage ?? current.isHomepage;
    if (nextIsHomepage && nextType !== 'page') throw badRequest(HOMEPAGE_NEEDS_PAGE);
    if (nextIsHomepage && !nextPublished) {
      throw badRequest(published === false
        ? 'The homepage must stay published. Make another page the homepage first'
        : HOMEPAGE_NEEDS_PUBLISHED);
    }
    if (parentId && nextType !== 'page') throw badRequest('Only a page can be below another page');

    const rows = await loadAddressRows();
    if (nextType !== 'page' && rows.some((row) => row.parentId === id)) {
      throw badRequest('Move the sub-pages of this page first');
    }
    const nextParent = nextType === 'page' ? (parentId !== undefined ? parentId : current.parentId) : null;
    assertParent(rows, id, nextParent);

    // The content does not change here: a guard can rename the page or stop the change
    const guarded = await beforeSavePage(
      { title: title ?? current.title, contentJson: workingContent(current) },
      { pageId: id, type: nextType, user: request.user!, reason: 'update' },
    );
    if (guarded.title !== (title ?? current.title)) title = guarded.title;

    // Build update object
    const updateData: Record<string, unknown> = { updatedAt: new Date() };
    if (title !== undefined) updateData.title = title;
    if (requestedSlug !== undefined) updateData.slug = requestedSlug;
    if (type !== undefined) updateData.type = type;
    if (isHomepage !== undefined) updateData.isHomepage = isHomepage;
    if (nextParent !== current.parentId) updateData.parentId = nextParent;

    const after = rows.map((row) => (row.id === id
      ? { ...row, slug: requestedSlug ?? row.slug, parentId: nextParent, type: nextType, published: nextPublished }
      : row));
    const plan = await planAddresses(after);

    const statements = [];
    if (isHomepage === true) {
      statements.push(db.update(pages).set({ isHomepage: false, updatedAt: new Date() }).where(eq(pages.isHomepage, true)));
    }
    statements.push(db.update(pages).set(updateData).where(eq(pages.id, id)), ...plan.statements);
    await runBatch(statements);
    if (isHomepage) await syncAddresses();

    // Going live takes the draft with it
    if (publishedChanges) {
      if (published) await publishPage(request.user!, await getPage(id), undefined, undefined, { ip: request.ip });
      else await unpublishPage(id, { user: request.user!, ip: request.ip });
    }

    const saved = await getPage(id);
    await audit(request, `${saved.type === 'template' ? 'template' : 'page'}.update`, { type: saved.type === 'template' ? 'template' : 'page', id, name: saved.title }, { published: saved.published });
    await emitPageSaved(id, request.user!, 'update');

    return saved;
}
