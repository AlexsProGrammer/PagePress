import { expect, it } from 'vitest';
import type { MenuItemInput } from '@pagepress/types';
import { flatten, move, nest, remove, shift } from './menuTree';

const item = (label: string, children: MenuItemInput[] = []): MenuItemInput => ({
  id: label, type: 'heading', label, targetId: null, url: '', newTab: false, cssClass: '', conditions: null, children,
});
const tree = [item('a', [item('a1', [item('a11')])]), item('b'), item('c')];
const shape = (rows: ReturnType<typeof flatten>) => rows.map((row) => `${'-'.repeat(row.depth)}${row.label}`).join(' ');

it('goes to the flat list and back', () => {
  expect(nest(flatten(tree))).toEqual(tree);
});

it('moves an entry with those below it, at most three levels deep', () => {
  const rows = flatten(tree);
  expect(shape(move(rows, 'a', 'c', 'after'))).toBe('b c a -a1 --a11');
  expect(shape(move(rows, 'c', 'a', 'before'))).toBe('c a -a1 --a11 b');
  expect(shape(move(rows, 'c', 'a1', 'inside'))).toBe('a -a1 --a11 --c b');
  // Too deep, or into itself
  expect(move(rows, 'c', 'a11', 'inside')).toBe(rows);
  expect(move(rows, 'a', 'b', 'inside')).toBe(rows);
  expect(move(rows, 'a', 'a11', 'after')).toBe(rows);
});

it('moves with the buttons and removes a whole branch', () => {
  const rows = flatten(tree);
  expect(shape(shift(rows, 'b', 'up'))).toBe('b a -a1 --a11 c');
  expect(shape(shift(rows, 'b', 'down'))).toBe('a -a1 --a11 c b');
  expect(shape(shift(rows, 'c', 'in'))).toBe('a -a1 --a11 b -c');
  expect(shape(shift(rows, 'a1', 'out'))).toBe('a a1 -a11 b c');
  expect(shift(rows, 'a', 'up')).toBe(rows);
  expect(shape(remove(rows, 'a'))).toBe('b c');
});
