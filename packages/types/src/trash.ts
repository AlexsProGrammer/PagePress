// PagePress v0.0.43 - 2026-12-31
// The trash and bulk actions, as the API and the admin see them

/** How long something stays in the trash before it is deleted for good */
export const TRASH_DAYS = 30;

export interface TrashItem {
  id: string;
  kind: 'page' | 'template' | 'sectionTemplate' | 'entry';
  /** The name of the content type of an entry */
  typeName?: string;
  title: string;
  /** The slug a page gets back. Empty for section templates */
  slug: string;
  deletedAt: string;
}

export interface TrashRef {
  id: string;
  kind: TrashItem['kind'];
  /** A new address, when the old one is taken */
  slug?: string;
}

/** Sent with 409 when a restore needs new addresses, in `details.taken` */
export interface TakenAddress {
  id: string;
  title: string;
  slug: string;
  suggestion: string;
}

export interface BulkResult {
  done: string[];
  failed: Array<{ id: string; title: string; message: string }>;
}
