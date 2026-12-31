// PagePress v0.0.36 - 2026-12-30
// Structured data (JSON-LD) for search engines: the website on the homepage, breadcrumbs, and articles for posts

const SCHEMA = 'https://schema.org';

export interface StructuredPage {
  title: string;
  description?: string;
  /** Absolute address of the page */
  url: string;
  isHomepage: boolean;
  type: 'page' | 'post';
  publishedAt: Date | null;
  updatedAt: Date | null;
  authorName?: string;
  /** The pages above this one, from the top down, with their absolute addresses */
  ancestors: Array<{ title: string; url: string }>;
}

export interface StructuredSite {
  name: string;
  /** Absolute address of the site, without a trailing slash */
  url: string;
}

/** Frequently asked questions of a page, from its accordions */
export function faqData(questions: ReadonlyArray<{ question: string; answer: string }>): Record<string, unknown>[] {
  if (!questions.length) return [];
  return [{
    '@context': SCHEMA,
    '@type': 'FAQPage',
    mainEntity: questions.map(({ question, answer }) => ({
      '@type': 'Question', name: question, acceptedAnswer: { '@type': 'Answer', text: answer },
    })),
  }];
}

/** The JSON-LD objects of one page. They need absolute addresses, so the site must have a URL */
export function structuredData(site: StructuredSite, page: StructuredPage): Record<string, unknown>[] {
  const items: Record<string, unknown>[] = [];

  if (page.isHomepage) {
    items.push({ '@context': SCHEMA, '@type': 'WebSite', name: site.name, url: `${site.url}/` });
  } else {
    const trail: Array<{ name: string; url: string }> = [
      { name: site.name, url: `${site.url}/` },
      ...page.ancestors.map((ancestor) => ({ name: ancestor.title, url: ancestor.url })),
      { name: page.title, url: page.url },
    ];
    items.push({
      '@context': SCHEMA,
      '@type': 'BreadcrumbList',
      itemListElement: trail.map((entry, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: entry.name,
        item: entry.url,
      })),
    });
  }

  if (page.type === 'post') {
    items.push({
      '@context': SCHEMA,
      '@type': 'Article',
      headline: page.title,
      description: page.description || undefined,
      url: page.url,
      mainEntityOfPage: page.url,
      datePublished: (page.publishedAt ?? page.updatedAt)?.toISOString(),
      dateModified: page.updatedAt?.toISOString(),
      author: page.authorName ? { '@type': 'Person', name: page.authorName } : undefined,
    });
  }
  return items;
}

/**
 * The script tags for the objects. `<` is written as \u003c, so that no text can end the script early
 */
export function jsonLdTags(items: Record<string, unknown>[]): string {
  return items
    .map((item) => `<script type="application/ld+json">${JSON.stringify(item).replace(/</g, '\\u003c')}</script>`)
    .join('\n  ');
}
