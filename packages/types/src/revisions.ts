// PagePress v0.0.26 - 2026-12-30
// Drafts, publishing and revisions, shared by the API and the admin

/**
 * publish: what went live. autosave: a saved draft. restore: the draft as it was
 * before a restore or discard. import: content brought in from outside.
 */
export const REVISION_KINDS = ['publish', 'autosave', 'restore', 'import'] as const;

export type RevisionKind = (typeof REVISION_KINDS)[number];

/** A revision without its content, as listed in the history */
export interface PageRevisionSummary {
  id: string;
  kind: RevisionKind;
  title: string;
  createdAt: string;
  /** null if the user has since been deleted */
  createdByUsername: string | null;
}

/** Sent with 409 when somebody else changed the draft first */
export interface DraftConflict {
  /** The version the server has now */
  version: number;
  savedBy: string | null;
  savedAt: string | null;
}
