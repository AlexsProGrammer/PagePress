// Results of GET /search, which the command palette of the admin shows

export const SEARCH_RESULT_KINDS = ['page', 'entry', 'template', 'sectionTemplate', 'globalElement', 'media', 'user'] as const;

export type SearchResultKind = typeof SEARCH_RESULT_KINDS[number];

export interface SearchResult {
  kind: SearchResultKind;
  id: string;
  title: string;
  /** Second line, such as the address of a page or the email of a user */
  detail?: string;
  /** The content type of an entry */
  type?: string;
}
