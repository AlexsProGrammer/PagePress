// What the canvas shows on top of a block's own markup: labels, placeholders and click shields.
// A block without an entry works too

import type { ComponentType, CSSProperties, ReactNode } from 'react';
import { Code2 } from 'lucide-react';
import { headingLevel, iconPixels } from '@pagepress/types';
import { textProp, type Props } from '@pagepress/blocks';
import { LoopCanvas } from './LoopCanvas';
import { useMenuData, useSampleTrail } from './menuData';
import { t } from '@/i18n';

export interface EditorState {
  isSelected: boolean;
  isHovered: boolean;
}

export interface EditorExtras {
  /** The text of the label that a selected block shows */
  label?: (props: Props) => string;
  /** The outline offset of the selection */
  outlineOffset?: number;
  /** A block that is not dragged by itself on the canvas */
  noDrag?: boolean;
  /** Classes of the element while its text is edited */
  editingClass?: string;
  placeholder?: (props: Props) => ReactNode;
  className?: (props: Props, empty: boolean) => string | undefined;
  style?: (props: Props, state: EditorState) => CSSProperties | undefined;
  overlay?: (props: Props) => ReactNode;
  extra?: (state: EditorState) => ReactNode;
  /** A hook that gets the data the server would load for the block. Called on every render of the block */
  useData?: (props: Props) => unknown;
  /** Put around the children of the block */
  wrap?: ComponentType<{ nodeId: string; children: ReactNode }>;
}

const noCode = (props: Props) =>
  ![props.html, props.css, props.javascript].some((part) => typeof part === 'string' && part.trim() !== '');

export const EDITOR_EXTRAS: Record<string, EditorExtras> = {
  Heading: { label: (props) => `H${headingLevel(props.level)}` },
  Div: { label: (props) => `<${textProp(props.htmlTag, 'div')}>` },
  Section: { noDrag: true },
  Text: { editingClass: 'pp-rich' },
  Button: { outlineOffset: 2 },
  Link: { outlineOffset: 2 },
  Divider: { outlineOffset: 2 },
  QueryLoop: { wrap: LoopCanvas },
  EntryContent: {
    placeholder: () => <p className="text-sm text-muted-foreground">{t('The text of the current entry appears here')}</p>,
  },
  Icon: { outlineOffset: 2, placeholder: () => <span className="text-muted-foreground text-sm">{t('No icon')}</span> },
  IconBox: {
    placeholder: (props) => {
      const size = iconPixels(props.iconSize, 48);
      return <div className="bg-muted rounded flex items-center justify-center" style={{ width: size, height: size }}>?</div>;
    },
  },
  Image: {
    className: (props) => (props.src ? undefined : 'relative border-2 border-dashed border-muted-foreground/25'),
    style: (props) => (props.src ? undefined : { minHeight: 200 }),
    placeholder: (props) => (props.src ? undefined : (
      <div className="text-center text-muted-foreground">
        <span className="text-4xl">🖼️</span>
        <p className="text-sm mt-2">{t('Click to add image')}</p>
      </div>
    )),
  },
  Spacer: {
    className: () => 'relative items-center justify-center',
    // The spacer is invisible on the page, so the editor marks where it is
    style: (_props, { isSelected, isHovered }) => ({
      outline: 'none',
      border: isSelected ? '2px solid #2563eb' : isHovered ? '2px dashed #60a5fa' : '1px dashed #d1d5db',
      backgroundColor: isSelected ? 'rgba(37, 99, 235, 0.1)' : 'rgba(156, 163, 175, 0.1)',
    }),
    overlay: (props) => <span className="text-xs text-muted-foreground select-none">{t('Spacer:')}{' '}{textProp(props.height, '40px')}</span>,
  },
  Video: {
    // Intercepts clicks, so that the element can be selected
    extra: ({ isSelected }) => (
      <div
        className="z-10 cursor-pointer"
        style={{ background: isSelected ? 'rgba(37, 99, 235, 0.05)' : 'transparent' }}
        title={t('Click to select, right-click for options')}
      />
    ),
  },
  NavMenu: {
    useData: useMenuData,
    placeholder: (props) => (
      <p className="text-sm text-muted-foreground">{props.menu ? t('This menu shows no entries') : t('Choose a menu in the settings')}</p>
    ),
  },
  Breadcrumbs: { useData: useSampleTrail },
  LanguageSwitcher: {
    placeholder: () => <p className="text-sm text-muted-foreground">{t('Language switcher')}</p>,
  },
  HTMLBlock: {
    className: (props) => (noCode(props) ? 'relative bg-muted border-2 border-dashed border-muted-foreground/25' : 'relative'),
    placeholder: () => (
      <div className="flex items-center justify-center h-full min-h-[inherit]">
        <div className="text-center text-muted-foreground">
          <Code2 className="h-8 w-8 mx-auto mb-2 opacity-50" />
          <p className="text-sm">{t('Add custom code')}</p>
        </div>
      </div>
    ),
    overlay: (props) => (noCode(props) ? null : (
      <div className="absolute top-2 right-2 bg-slate-800 text-slate-200 px-2 py-0.5 rounded text-xs flex items-center gap-1 z-10">
        <Code2 className="h-3 w-3" />
        {t('Code')}
      </div>
    )),
  },
};
