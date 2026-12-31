// The check of the translations: every text of the admin has a German one. A missing key fails CI

/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { scan } from './scan';
import { sharedTexts } from './shared';

const src = resolve(__dirname, '..');
const locales = resolve(__dirname, 'locales');
const placeholders = (text: string) => new Set([...text.matchAll(/\{\{(\w+)\}\}/g)].map((match) => match[1]));

describe('translations of the admin', () => {
  const found = scan(src);

  it('leaves no text on screen without a translation call', () => {
    expect(found.plain).toEqual([]);
  });

  for (const language of readdirSync(locales)) {
    const texts = Object.assign(
      {},
      ...readdirSync(resolve(locales, language)).map(
        (file) => JSON.parse(readFileSync(resolve(locales, language, file), 'utf8')) as Record<string, string>
      )
    ) as Record<string, string>;

    it(`has no missing keys in ${language}`, () => {
      const keys = new Set([...found.keys.keys(), ...sharedTexts()]);
      expect([...keys].filter((key) => !(key in texts))).toEqual([]);
    });

    it(`invents no placeholders in ${language}`, () => {
      const wrong = Object.entries(texts).filter(([key, text]) => {
        const known = placeholders(key);
        return [...placeholders(text)].some((name) => !known.has(name));
      });
      expect(wrong).toEqual([]);
    });
  }
});
