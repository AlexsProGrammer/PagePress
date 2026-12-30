// PagePress v0.0.31 - 2026-12-30
// Global settings types

import type { Theme, ThemeColor, ThemeElements, ThemeSpacing, ThemeTypography } from '@pagepress/types';

// The theme's shape and defaults live in @pagepress/types
export type GlobalThemeSettings = Theme;
export type GlobalColor = ThemeColor;
export type GlobalTypography = ThemeTypography;
export type GlobalElementDefaults = ThemeElements;
export type SpacingConfig = ThemeSpacing;
export type { ThemeBreakpoint } from '@pagepress/types';

/**
 * Page-specific settings
 */
export interface PageSettings {
  // General settings
  disableHeader: boolean;
  disableFooter: boolean;
  fullWidth?: boolean;
  transparentHeader?: boolean;
  backgroundColor?: string;
  customBodyClass?: string;
  
  // Template assignment
  headerTemplateId?: string;
  footerTemplateId?: string;
  
  // SEO settings
  metaTitle?: string;
  metaDescription?: string;
  canonicalUrl?: string;
  noIndex: boolean;
  noFollow: boolean;
  
  // Social/OG settings
  ogTitle?: string;
  ogDescription?: string;
  ogImage?: string;
  twitterTitle?: string;
  twitterDescription?: string;
  twitterImage?: string;
  
  // Custom code
  customCss?: string;
  jsHead?: string;
  jsBody?: string;
  externalCss?: string;
  externalJs?: string;
}

/**
 * Default page settings
 */
export const DEFAULT_PAGE_SETTINGS: PageSettings = {
  disableHeader: false,
  disableFooter: false,
  fullWidth: false,
  transparentHeader: false,
  noIndex: false,
  noFollow: false,
};
