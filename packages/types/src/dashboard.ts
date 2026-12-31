// What the dashboard widgets get from the API

/** What a new site starts with */
export const SITE_STARTS = [
  'welcome', 'empty',
  // Starter pages
  'company', 'landing', 'portfolio', 'blog', 'contact', 'coming-soon',
] as const;
export type SiteStart = typeof SITE_STARTS[number];

export interface DashboardPage {
  id: string;
  title: string;
  /** `page`, or the slug of the content type of an entry */
  type: string;
  published: boolean;
  /** Has changes that are not on the website */
  hasDraft: boolean;
  /** When the user (recent) or somebody (drafts) last changed it */
  editedAt: string;
}

export const CHECKLIST_ITEMS = [
  'logo', 'favicon', 'homepage', 'header', 'footer', 'imprint', 'privacy', 'indexing',
] as const;
export type ChecklistItemId = typeof CHECKLIST_ITEMS[number];

export interface ChecklistItem {
  id: ChecklistItemId;
  done: boolean;
  /** The page or template that the entry is about, if it exists already */
  targetId: string | null;
}

export type AttentionItem =
  | { kind: 'notFound'; addresses: Array<{ path: string; hits: number }> }
  | { kind: 'missingAltText'; count: number }
  | { kind: 'noBackup'; lastBackupAt: string | null }
  | { kind: 'failedJobs'; count: number; lastError: string | null };
