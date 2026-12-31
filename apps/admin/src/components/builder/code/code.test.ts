import { describe, expect, it } from 'vitest';
import { DEFAULT_THEME } from '@pagepress/types';
import { errorPosition, formatCode } from './format';
import { codeSuggestions } from './suggestions';

describe('suggestions of the code editor', () => {
  it('has the theme variables, the classes of the site and %root%', () => {
    const labels = codeSuggestions('css', DEFAULT_THEME, ['card']).map((s) => s.label);
    expect(labels).toContain('%root%');
    expect(labels).toContain('.card');
    expect(labels.some((label) => label.startsWith('--pp-'))).toBe(true);
    expect(codeSuggestions('html', DEFAULT_THEME, ['card']).map((s) => s.label)).toContain('card');
  });
});

describe('formatting', () => {
  it('formats the three languages and keeps %root%', async () => {
    expect(await formatCode('%root%:hover{color:red}', 'css')).toBe('%root%:hover {\n  color: red;\n}');
    expect(await formatCode('const a={b:1}', 'javascript')).toBe('const a = { b: 1 };');
    expect(await formatCode('<div><p>x</p></div>', 'html')).toContain('<p>x</p>');
  });

  it('says where an error is', async () => {
    const error = await formatCode('function (', 'javascript').catch((e: unknown) => e);
    expect(errorPosition(error)?.line).toBe(1);
  });
});
