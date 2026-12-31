// What a paste from the system clipboard becomes: elements copied on any PagePress site,
// pictures, or text

import { createElement } from 'react';
import { Element } from '@craftjs/core';
import type { SerializedNodes } from '@craftjs/core';
import { componentResolver } from '../resolver';
import { parseClipboard } from './clipboard';
import type { EditorQuery, SerializedTree } from './nodeTree';
import { t } from '@/i18n';

const IMAGE_ADDRESS = /^(?:https?:\/\/\S+|\/uploads\/\S+)\.(?:png|jpe?g|gif|webp|avif|svg)(?:\?\S*)?$/i;

export const isImageAddress = (text: string) => IMAGE_ADDRESS.test(text.trim());

/** Paragraphs are divided by empty lines, or without any by single lines */
export function paragraphs(text: string): string[] {
  const clean = text.replace(/\r\n?/g, '\n').trim();
  return clean.split(/\n\s*\n/.test(clean) ? /\n\s*\n/ : /\n/).map((part) => part.trim()).filter(Boolean);
}

/** A short line without punctuation at its end, followed by more text, is taken as a heading */
export function isHeadingLine(part: string, hasFollowing: boolean): boolean {
  return hasFollowing && part.length <= 80 && !part.includes('\n') && !/[.!?,;:…]$/.test(part);
}

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** One element per paragraph, in order */
export function textElements(query: EditorQuery, text: string) {
  const parts = paragraphs(text);
  return parts.map((part, i) => {
    const html = escapeHtml(part).replace(/\n/g, '<br>');
    return isHeadingLine(part, i < parts.length - 1)
      ? createElement(Element, { is: componentResolver.Heading, level: 2, text: part, htmlContent: html })
      : createElement(Element, { is: componentResolver.Text, text: part, htmlContent: `<p>${html}</p>` });
  }).map((element) => query.parseReactElement(element).toNodeTree());
}

export function imageElement(query: EditorQuery, src: string, alt: string) {
  return query.parseReactElement(createElement(Element, { is: componentResolver.Image, src, alt })).toNodeTree();
}

/**
 * The elements in a text from the clipboard, or null if it is something else. Throws if it says
 * it is elements but cannot be used: a tag name as type would put any DOM element into the builder
 */
export function elementsFromText(text: string): SerializedTree | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith('{') || !trimmed.includes('"pagepress/nodes"')) return null;
  const tree = parseClipboard(trimmed);
  if (Object.values(tree.nodes).some((node) => typeof node.type === 'string')) throw new Error(t('Plain HTML elements cannot be pasted'));
  return tree;
}

/** Whether pasting the elements would add code, which needs `code.write` */
export function containsCode(nodes: SerializedNodes): boolean {
  return Object.values(nodes).some((node) => {
    const props = node.props as { html?: string; css?: string; javascript?: string; metadata?: { customCSS?: string }; elementMetadata?: { customCSS?: string } };
    const isBlock = typeof node.type === 'object' && node.type.resolvedName === 'HTMLBlock';
    return (isBlock && [props.html, props.css, props.javascript].some((code) => code?.trim()))
      || !!props.metadata?.customCSS?.trim() || !!props.elementMetadata?.customCSS?.trim();
  });
}

/** The files of this site's media that the elements name */
export function mediaAddresses(nodes: SerializedNodes): string[] {
  const found = JSON.stringify(nodes).match(/\/uploads\/[^"'\\)\s]+/g) ?? [];
  return [...new Set(found)];
}
