// The canvas shows what the public page shows: bound values and the rules for each preview viewer

import { describe, it, expect } from 'vitest';
import { isVisible, type VisibilityRules } from '@pagepress/types';
import { bindProps, canvasDevice, fieldValueFrom, previewContext } from './canvas';

const values: Record<string, string> = {
  'site.title': 'Acme',
  'page.title': 'About us',
  'user.name': '',
};
const valueOf = (field: string) => values[field] ?? '';

const memberOnly: VisibilityRules = {
  enabled: true,
  groupLogic: 'and',
  groups: [{ id: 'g', logic: 'and', conditions: [{ id: 'c', subject: 'user.logged_in', operator: 'equals', value: '' }] }],
};

describe('bindProps', () => {
  it('replaces a bound text with its value and drops the rich text', () => {
    const props = { text: 'Static', htmlContent: '<p>Rich</p>', level: 'h2' };
    const bound = bindProps(props, { text: { field: 'site.title', fallback: '' } }, valueOf);
    expect(bound).toEqual({ text: 'Acme', htmlContent: '', level: 'h2' });
  });

  it('uses the fallback when the value is empty, and keeps the static value when there is none', () => {
    const props = { text: 'Static' };
    expect(bindProps(props, { text: { field: 'user.name', fallback: 'Guest' } }, valueOf).text).toBe('Guest');
    expect(bindProps(props, { text: { field: 'user.name', fallback: '' } }, valueOf).text).toBe('Static');
  });

  it('returns the props unchanged without bindings', () => {
    const props = { text: 'Static' };
    expect(bindProps(props, undefined, valueOf)).toBe(props);
  });

  it('binds other props too, such as the image source', () => {
    const bound = bindProps({ src: '/uploads/a.png' }, { src: { field: 'site.title', fallback: '' } }, valueOf);
    expect(bound.src).toBe('Acme');
  });
});

describe('page fields on the canvas', () => {
  it('shows the title and slug as they are typed, before saving', () => {
    const page = { title: 'New title', slug: 'new-slug' };
    expect(fieldValueFrom(page, { 'page.title': 'Saved title' }, 'page.title')).toBe('New title');
    expect(fieldValueFrom(page, {}, 'page.slug')).toBe('new-slug');
  });

  it('takes the other fields from the server, and nothing without a page', () => {
    expect(fieldValueFrom(null, { 'site.title': 'Acme' }, 'site.title')).toBe('Acme');
    expect(fieldValueFrom(null, {}, 'page.title')).toBe('');
  });
});

describe('preview viewers', () => {
  it('shows a visitor as logged out, and the editor and admin as logged in with their role', () => {
    expect(isVisible(memberOnly, previewContext('visitor', { role: 'admin' }, false), 'desktop')).toBe(false);
    expect(isVisible(memberOnly, previewContext('editor', null, false), 'desktop')).toBe(true);
    expect(previewContext('admin', null, true)).toEqual({ loggedIn: true, role: 'admin', isHomepage: true });
  });

  it('uses the account of the builder for "Me", and a visitor when nobody is logged in', () => {
    expect(previewContext('self', { role: 'editor' }, false)).toEqual({ loggedIn: true, role: 'editor', isHomepage: false });
    expect(previewContext('self', null, false)).toEqual({ loggedIn: false, role: 'visitor', isHomepage: false });
  });
});

describe('canvas device', () => {
  it('maps the breakpoints to the three devices of the conditions', () => {
    expect(canvasDevice('desktop')).toBe('desktop');
    expect(canvasDevice('tablet')).toBe('tablet');
    expect(canvasDevice('mobile')).toBe('mobile');
    expect(canvasDevice('mobilePortrait')).toBe('mobile');
  });
});
