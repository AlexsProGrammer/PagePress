// PagePress v0.0.34 - 2026-12-30
// Loads the style classes for the builder and keeps one stylesheet with their CSS in the canvas.
// The CSS comes from the same function as on the public site

import { useEffect, useLayoutEffect } from 'react';
import { classesCss } from '@pagepress/types';
import { useStyleClassStore } from '@/stores/styleClasses';
import { useBreakpointWidths } from '../global/useTheme';

/** The id of the stylesheet in the document. One per builder */
export const CLASS_STYLESHEET_ID = 'pp-style-classes';

/** Mount once in the builder: it loads the classes and writes their CSS while it is open */
export function StyleClassesSync() {
  const classes = useStyleClassStore((state) => state.classes);
  const loaded = useStyleClassStore((state) => state.loaded);
  const widths = useBreakpointWidths();

  useEffect(() => {
    if (!loaded) void useStyleClassStore.getState().load();
  }, [loaded]);

  useLayoutEffect(() => {
    let tag = document.getElementById(CLASS_STYLESHEET_ID) as HTMLStyleElement | null;
    if (!tag) {
      tag = document.createElement('style');
      tag.id = CLASS_STYLESHEET_ID;
      document.head.appendChild(tag);
    }
    // The canvas imitates the narrow screens with the same .bp-* rules as the elements
    tag.textContent = classesCss(classes.map((cls) => [cls]), widths, { simulate: true });
  }, [classes, widths]);

  useLayoutEffect(() => () => document.getElementById(CLASS_STYLESHEET_ID)?.remove(), []);

  return null;
}
