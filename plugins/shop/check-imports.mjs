// The shop builds only on the public SDK: nothing from the apps, and no way out of its own folder

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = fileURLToPath(new URL('./src', import.meta.url));
const forbidden = /(?:from\s+|import\s*\(\s*|require\s*\(\s*)['"](?:[^'"]*apps\/|\.\.\/|api\/|@pagepress\/types)/;
const bad = readdirSync(src, { recursive: true })
  .filter((name) => /\.tsx?$/.test(name))
  .filter((name) => forbidden.test(readFileSync(join(src, name), 'utf8')));
if (bad.length) {
  console.error(`These files import from the core: ${bad.join(', ')}`);
  process.exit(1);
}
