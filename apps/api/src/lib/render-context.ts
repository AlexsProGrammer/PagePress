// PagePress v0.0.33 - 2026-12-30
// What a render knows about the site, the page and the visitor. Dynamic data and visibility are read from it

import type { StoredSettings } from './settings-service.js';

/** The page that is rendered. Null for the 404 page */
export interface PageInfo {
  id: string;
  title: string;
  slug: string;
  isHomepage: boolean;
  createdAt: Date | null;
  authorName: string;
}

/** The logged-in user. Null for a visitor. Visitor accounts come with plan 41 */
export interface Viewer {
  username: string;
  email: string;
  role: string;
}

export interface RenderContext {
  site: StoredSettings;
  page: PageInfo | null;
  viewer: Viewer | null;
  /** The current item of a query loop. Empty until plan 34 */
  item: null;
}
