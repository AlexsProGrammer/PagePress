// The editor's form of a menu: a flat list in the order of the page, each entry with its depth.
// An entry moves together with the entries below it

import { MENU_DEPTH, type MenuItemInput } from '@pagepress/types';

export interface Row extends Omit<MenuItemInput, 'children'> {
  /** For the editor only */
  key: string;
  depth: number;
}

let next = 0;
export const newKey = () => `row-${++next}`;

export function flatten(items: MenuItemInput[], depth = 0): Row[] {
  return items.flatMap(({ children, ...item }) => [{ ...item, key: item.id ?? newKey(), depth }, ...flatten(children, depth + 1)]);
}

export function nest(rows: Row[]): MenuItemInput[] {
  const result: MenuItemInput[] = [];
  const open: MenuItemInput[] = [];
  for (const row of rows) {
    const { id, type, label, targetId, url, newTab, cssClass, conditions, depth } = row;
    const made: MenuItemInput = { id, type, label, targetId, url, newTab, cssClass, conditions, children: [] };
    open.length = depth;
    (depth === 0 ? result : open[depth - 1]!.children).push(made);
    open[depth] = made;
  }
  return result;
}

/** The index after the entry and everything below it */
function end(rows: Row[], index: number): number {
  let at = index + 1;
  while (at < rows.length && rows[at]!.depth > rows[index]!.depth) at++;
  return at;
}

export type Place = 'before' | 'inside' | 'after';

/** Move an entry and those below it. Returns the same list when that is not possible */
export function move(rows: Row[], key: string, targetKey: string, place: Place): Row[] {
  const from = rows.findIndex((row) => row.key === key);
  if (from < 0) return rows;
  const block = rows.slice(from, end(rows, from));
  if (block.some((row) => row.key === targetKey)) return rows;
  const rest = [...rows.slice(0, from), ...rows.slice(from + block.length)];
  const target = rest.findIndex((row) => row.key === targetKey);
  if (target < 0) return rows;

  const depth = rest[target]!.depth + (place === 'inside' ? 1 : 0);
  const height = Math.max(...block.map((row) => row.depth)) - block[0]!.depth;
  if (depth + height >= MENU_DEPTH) return rows;

  const at = place === 'before' ? target : end(rest, target);
  const shift = depth - block[0]!.depth;
  return [...rest.slice(0, at), ...block.map((row) => ({ ...row, depth: row.depth + shift })), ...rest.slice(at)];
}

/** The entry with the same parent before (-1) or after (1) this one */
function sibling(rows: Row[], index: number, direction: -1 | 1): Row | undefined {
  const { depth } = rows[index]!;
  for (let at = direction < 0 ? index - 1 : end(rows, index); rows[at]; at += direction) {
    if (rows[at]!.depth < depth) return undefined;
    if (rows[at]!.depth === depth) return rows[at];
  }
  return undefined;
}

export type Shift = 'up' | 'down' | 'in' | 'out';

/** What the buttons of an entry do, for those who do not drag */
export function shift(rows: Row[], key: string, direction: Shift): Row[] {
  const index = rows.findIndex((row) => row.key === key);
  if (index < 0) return rows;
  if (direction === 'out') {
    let parent = index - 1;
    while (parent >= 0 && rows[parent]!.depth >= rows[index]!.depth) parent--;
    return parent < 0 ? rows : move(rows, key, rows[parent]!.key, 'after');
  }
  const other = sibling(rows, index, direction === 'down' ? 1 : -1);
  if (!other) return rows;
  return move(rows, key, other.key, direction === 'up' ? 'before' : direction === 'down' ? 'after' : 'inside');
}

export function remove(rows: Row[], key: string): Row[] {
  const index = rows.findIndex((row) => row.key === key);
  return index < 0 ? rows : [...rows.slice(0, index), ...rows.slice(end(rows, index))];
}
