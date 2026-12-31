// PagePress v0.0.33 - 2026-12-30
// Resolves dynamic data fields. The public renderer, the builder and /dynamic-data/resolve all use it

import { eq } from 'drizzle-orm';
import { SOCIAL_NETWORKS, type DynamicDataField, type VisibilityContext, itemValue } from '@pagepress/types';
import { db } from './db.js';
import { users } from './schema.js';
import type { PageInfo, RenderContext } from './render-context.js';

/** The page fields that a binding can show, loaded for one page */
export interface PageRow {
  id: string;
  title: string;
  slug: string;
  isHomepage?: boolean;
  createdAt?: Date | null;
  authorId?: string | null;
  /** When the caller has read it with the page */
  authorName?: string | null;
}

/** The page as the render context sees it, with the name of its author */
export async function loadPageInfo(page: PageRow): Promise<PageInfo> {
  let authorName = page.authorName ?? '';
  if (page.authorName === undefined && page.authorId) {
    const [author] = await db
      .select({ username: users.username })
      .from(users)
      .where(eq(users.id, page.authorId))
      .limit(1);
    authorName = author?.username ?? '';
  }

  return {
    id: page.id,
    title: page.title,
    slug: page.slug,
    isHomepage: page.isHomepage ?? false,
    createdAt: page.createdAt ?? null,
    authorName,
    type: (page as PageRow & { type?: string }).type,
  };
}

/** The value of a field, or '' when there is none in this context */
export function resolveField(field: DynamicDataField, ctx: RenderContext): string {
  const { site, page, viewer } = ctx;

  switch (field) {
    case 'site.title':
      return site.siteTitle;
    case 'site.description':
      return site.siteDescription;
    case 'site.url':
      return site.siteUrl;
    case 'site.logo':
      return site.logoUrl;
    case 'page.title':
      return page?.title ?? '';
    case 'page.slug':
      return page?.slug ?? '';
    case 'page.date':
      return page?.createdAt ? new Date(page.createdAt).toLocaleDateString(ctx.lang?.multilingual ? ctx.lang.tag : undefined) : '';
    case 'page.author':
      return page?.authorName ?? '';
    case 'user.name':
      return viewer?.username ?? '';
    case 'user.email':
      return viewer?.email ?? '';
    case 'user.role':
      return viewer?.role ?? '';
    case 'member.name':
      return ctx.member?.name ?? '';
    case 'member.email':
      return ctx.member?.email ?? '';
    case 'archive.title':
      return ctx.archive?.title ?? '';
    case 'search.query':
      return ctx.archive?.search ?? '';
    default: {
      if (field.startsWith('item.')) return ctx.item ? itemValue(ctx.item, field.slice(5)) : '';
      const network = SOCIAL_NETWORKS.find((name) => field === `site.social.${name}`);
      return network ? site.socialLinks[network] : '';
    }
  }
}

/**
 * What the visibility rules need to know. Visitors have the role 'visitor'.
 * Without a context, as on a template preview, everyone is a visitor
 */
export function visibilityContextOf(ctx: RenderContext | undefined): VisibilityContext {
  return {
    loggedIn: !!ctx?.viewer,
    role: ctx?.viewer?.role ?? 'visitor',
    isHomepage: ctx?.page?.isHomepage ?? false,
    memberGroups: ctx?.member?.groups ?? null,
  };
}
