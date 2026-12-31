// Formatting with Prettier, which is only loaded when it is used

const ROOT_STAND_IN = '.pp-root-placeholder';

export type FormatLanguage = 'html' | 'css' | 'javascript';

export function canFormat(language: string): language is FormatLanguage {
  return language === 'html' || language === 'css' || language === 'javascript';
}

/** Throws an error with `loc` if the code cannot be read */
export async function formatCode(code: string, language: FormatLanguage): Promise<string> {
  const prettier = await import('prettier/standalone');
  const plugins = await Promise.all([
    import('prettier/plugins/html'),
    import('prettier/plugins/postcss'),
    import('prettier/plugins/babel'),
    import('prettier/plugins/estree'),
  ]);
  const parser = language === 'javascript' ? 'babel' : language;
  // %root% is not CSS, so it is swapped out while formatting
  const source = language === 'css' ? code.replaceAll('%root%', ROOT_STAND_IN) : code;
  const result = await prettier.format(source, { parser, plugins, singleQuote: true });
  return result.replaceAll(ROOT_STAND_IN, '%root%').replace(/\n$/, '');
}

/** Where the error is, if Prettier says */
export function errorPosition(error: unknown): { line: number; column: number } | null {
  const loc = (error as { loc?: { start?: { line?: number; column?: number } } } | null)?.loc?.start;
  return loc?.line ? { line: loc.line, column: loc.column ?? 1 } : null;
}
