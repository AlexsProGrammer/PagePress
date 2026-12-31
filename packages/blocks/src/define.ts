// What a block is. One file per block; the builder, the public site and later plugins read the same

import type { ComponentType, ReactNode } from 'react';
import type { z } from 'zod';
import type { BlockRules, DynamicDataField, MediaItem, SiteSettings, Theme } from '@pagepress/types';

export type { BlockRules };
export type ConsentTexts = Pick<SiteSettings,
  'consentTitle' | 'consentText' | 'consentAcceptLabel' | 'consentRejectLabel' | 'consentSettingsLabel' | 'consentPolicyUrl'>;
export type Props = Record<string, unknown>;

export type BlockCategory = 'layout' | 'basic' | 'media' | 'forms' | 'advanced';

export interface Option {
  value: string | number;
  label: string;
}

interface ControlBase {
  label: string;
  /** A heading above the control, which starts a group of its own */
  group?: string;
  /** The prop it edits, when the key of the control is not the prop (two controls for one prop) */
  prop?: string;
  showIf?: (props: Props) => boolean;
  /** A line below the control */
  hint?: (props: Props, theme: Theme) => string | undefined;
  /** More changes that belong to a change of this value. Mutates `props` */
  onChange?: (props: Props, value: unknown) => void;
  /** Shown while the prop has no value */
  fallback?: unknown;
  placeholder?: string | ((props: Props) => string);
  /** A prop that can be bound to dynamic data, with the kinds of fields it takes */
  dynamic?: ReadonlyArray<'text' | 'url' | 'image'>;
}

export type Control =
  | (ControlBase & { type: 'text' | 'link' | 'code' })
  | (ControlBase & {
      type: 'richtext';
      /** The prop that holds the HTML; the control's prop holds the plain text */
      htmlProp: string;
      /** Edited on the canvas too, with a pencil */
      inline?: boolean;
      /** Whether the plain text is kept in the control's prop */
      syncsText?: boolean;
      /** Only inline formatting, as in a heading */
      minimal?: boolean;
      /** The HTML to start with when there is none */
      initialHtml?: (props: Props) => string;
    })
  | (ControlBase & { type: 'number'; min: number; max: number; step: number; suffix?: string })
  | (ControlBase & { type: 'select'; options: Option[] | ((props: Props, theme: Theme) => Option[]) })
  | (ControlBase & { type: 'switch' })
  | (ControlBase & { type: 'color' })
  | (ControlBase & { type: 'icon' })
  | (ControlBase & { type: 'tag' })
  | (ControlBase & { type: 'list' })
  | (ControlBase & { type: 'unit'; units: ReadonlyArray<'px' | '%' | 'vw' | 'vh' | 'rem' | 'fr' | 'auto'>; min?: number; max?: number; themeDefault?: (theme: Theme) => string })
  | (ControlBase & {
      type: 'image' | 'media';
      accept: 'image' | 'video';
      /** Show the chosen picture below */
      preview?: boolean;
      /** The library's alternative text goes into this prop */
      altProp?: string;
      readOnly?: boolean;
    });

/** What the server knows about a form and its fields. The editor has none of it */
export interface FormEnv {
  /** Form: where it is sent to, and the signed time the page was made */
  action?: string;
  token?: string;
  turnstileSiteKey?: string;
  /** Form: proves a logged-in member */
  csrf?: string;
  /** Field: its name in the form, and what the visitor sent before */
  name?: string;
  value?: string;
  error?: string;
  /** The first field with an error gets the focus */
  autofocus?: boolean;
  /** Form: the answer after sending without JavaScript */
  message?: string;
  failure?: string;
}

/** What a View needs from the place where it is rendered */
export interface RenderEnv {
  /** `server` is the public page, `preview` the builder's preview, `builder` the editable canvas */
  mode: 'server' | 'preview' | 'builder';
  /** Shown inside the builder by the server: no scripts, no styles of its own */
  canvas?: boolean;
  form?: FormEnv;
  /** The first image of the document, which is loaded at once */
  firstImage?: boolean;
  /** A text of PagePress in the language of the request. Missing for a site with one language */
  text?: (english: string) => string;
  /** A Lucide icon as SVG, or null for a name that does not exist */
  icon: (name: unknown, size: number, strokeWidth: number) => ReactNode;
  /** The texts of the consent banner, from the site settings. The editor shows the defaults */
  consent?: ConsentTexts;
  /** The library entry of an upload, if known */
  media?: (url: string) => MediaItem | undefined;
  /** Clean HTML. Only `safeHtml` calls this */
  sanitize: (html: string, kind: 'rich' | 'code') => string;
}

export interface ViewProps {
  props: Props;
  /** ID, classes and checked attributes. Every View puts them on its element */
  attrs: Record<string, unknown>;
  children?: ReactNode;
  env: RenderEnv;
  /** The editor's label, at the start of the element */
  overlay?: ReactNode;
  /** The editor in place of the block's text */
  content?: ReactNode;
  /** What the editor shows when the block has nothing to show */
  placeholder?: ReactNode;
  /** More editor content inside the block, such as the click shield of a video */
  extra?: ReactNode;
}

/** The request a block is rendered for, as far as `load` needs it */
export interface BlockPage {
  /** Null for a visitor */
  viewer: { username: string; role: string } | null;
  /** The logged-in member. `csrf` belongs into every change */
  member?: { id: string; name: string; email: string; csrf: string } | null;
  /** The parameters of the address */
  query: Readonly<Record<string, string>>;
  /** Set on archive and category pages */
  archive?: { type: string; term?: { id: string; slug: string } };
  /** The language of the request, such as `en`. Missing for a site with one language */
  lang?: string;
}

export interface BlockContext extends Partial<BlockPage> {
  /** The current entry: of an entry page, its template or a loop */
  item?: { id: string; type: string; title: string; url: string } | null;
  /** The page, site and visitor, as dynamic data sees them */
  resolve: (field: DynamicDataField) => string;
  signal: AbortSignal;
  /** Data only the server has, such as the content of the current entry or the categories to filter by */
  source?: (name: string, props: Props) => Promise<unknown>;
}

/** A block that a new one from the list of elements already holds */
export interface PaletteChild {
  block: string;
  props?: Props;
  children?: PaletteChild[];
}

export interface BlockDefinition {
  /** The name in stored content. Plugins use a prefix, such as `shop/product-list` */
  name: string;
  /** Raise together with `upgrade` when stored props change their form */
  version: number;
  label: string;
  /** A Lucide icon name */
  icon: string;
  category: BlockCategory;
  /** The entry in the list of elements */
  palette: { id: string; description: string; props?: Props; children?: PaletteChild[] };
  /** The props a new block gets */
  defaults: Props;
  /**
   * Checks stored props one by one. A value that does not fit is left out, so the block uses its
   * own default. Never give a field a default here: that would change existing pages
   */
  schema: z.ZodObject;
  controls: Record<string, Control>;
  /** Whether other blocks go inside: false, true, or a list of block names */
  accepts: boolean | readonly string[];
  /** Its CSS */
  css: (props: Props, isRoot: boolean) => BlockRules;
  /** Server only: data the View needs. Runs before rendering, with a time limit */
  load?: (props: Props, ctx: BlockContext) => Promise<unknown>;
  View: ComponentType<ViewProps & { data?: unknown }>;
  /** A small script without framework, added once to a page that needs it */
  script?: string | ((props: Props) => string | undefined);
  upgrade?: (props: Props, fromVersion: number) => Props;
}

export function defineBlock(block: BlockDefinition): BlockDefinition {
  return block;
}
