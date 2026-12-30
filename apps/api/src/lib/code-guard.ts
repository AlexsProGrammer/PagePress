// PagePress v0.0.23 - 2026-12-30
// Checks on save that only users with code.write add or change custom code

import { isAllowedTag, isDangerousAttrName, sanitizeRichText } from './content-safety.js';
import { forbidden } from './errors.js';
import type { Actor } from './permissions.js';

type JsonObject = Record<string, unknown>;

export interface CodePart {
  /** Shown in the error message */
  element: string;
  /** Two parts with the same signature are the same code */
  signature: string;
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function resolvedName(type: unknown): string {
  return isObject(type) ? text(type.resolvedName) : text(type);
}

/**
 * Call `visit` for every serialized Craft.js node, whatever the surrounding format is
 * (a page is a map of nodes, a section template is a single node).
 */
function walkNodes(value: unknown, visit: (node: JsonObject, props: JsonObject, id: string) => void, key = ''): void {
  if (Array.isArray(value)) {
    value.forEach((item) => walkNodes(item, visit, key));
    return;
  }
  if (!isObject(value)) return;
  if (value.type !== undefined && isObject(value.props)) visit(value, value.props, key);
  for (const [childKey, child] of Object.entries(value)) walkNodes(child, visit, childKey);
}

/**
 * All code of a piece of content: Code Blocks, element CSS, and markup the builder
 * would turn into code (native elements, unsafe tags and attributes)
 */
export function findCode(contentJson: unknown): CodePart[] {
  const parts: CodePart[] = [];

  walkNodes(contentJson, (node, props, id) => {
    const name = resolvedName(node.type);
    const metadata = [props.metadata, props.elementMetadata].filter(isObject);
    const label = metadata.map((m) => text(m.customName)).find(Boolean)
      || text(node.displayName) || name || 'element';
    const element = id ? `"${label}" (${id})` : `"${label}"`;
    const add = (...signature: unknown[]) => parts.push({ element, signature: JSON.stringify(signature) });

    // A string type is a plain DOM element, which takes any prop in the builder
    if (typeof node.type === 'string') add('element', node.type, props);

    if (name === 'HTMLBlock') {
      const code = [text(props.html), text(props.css), text(props.javascript)];
      if (code.some((value) => value.trim())) add('block', ...code);
    }

    if (props.htmlTag !== undefined && props.htmlTag !== '' && !isAllowedTag(props.htmlTag)) {
      add('tag', props.htmlTag);
    }

    for (const entry of metadata) {
      if (text(entry.customCSS).trim()) add('css', entry.customCSS);
      if (!Array.isArray(entry.customAttributes)) continue;
      for (const attr of entry.customAttributes.filter(isObject)) {
        const attrName = text(attr.name);
        if (attrName && isDangerousAttrName(attrName)) add('attribute', attrName, attr.value);
      }
    }
  });

  return parts;
}

/**
 * Throw 403 if `after` has code that `before` did not have. Existing code may stay,
 * move or be removed; a copy of it counts as new.
 */
export function assertCodeAllowed(actor: Actor, before: unknown, after: unknown): void {
  if (actor.permissions.includes('code.write')) return;

  const existing = new Map<string, number>();
  for (const { signature } of findCode(before)) {
    existing.set(signature, (existing.get(signature) ?? 0) + 1);
  }

  for (const { element, signature } of findCode(after)) {
    const left = existing.get(signature) ?? 0;
    if (left === 0) {
      throw forbidden(`Missing permission: code.write. You cannot add or change custom code in element ${element}.`);
    }
    existing.set(signature, left - 1);
  }
}

/**
 * Copy of the content with all rich text sanitised
 */
export function sanitizeContent(contentJson: JsonObject): JsonObject {
  const copy = structuredClone(contentJson);
  walkNodes(copy, (_node, props) => {
    if (typeof props.htmlContent === 'string') {
      props.htmlContent = sanitizeRichText(props.htmlContent);
    }
  });
  return copy;
}

/**
 * What a save route stores: refuses new code from users without code.write,
 * and sanitises rich text for everybody
 */
export function guardContent(actor: Actor, before: unknown, after: JsonObject): JsonObject {
  assertCodeAllowed(actor, before, after);
  return sanitizeContent(after);
}
