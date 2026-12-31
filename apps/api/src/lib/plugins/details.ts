// What a plugin brings, read from its files without running any of them

import * as fs from 'fs';
import * as path from 'path';
import type { Manifest } from './manifest.js';

const CHANGELOG_LIMIT = 20_000;

/** The tables its migrations create */
function declaredTables(folder: string): string[] {
  const dir = path.join(folder, 'migrations');
  if (!fs.existsSync(dir)) return [];
  const tables = fs.readdirSync(dir).filter((name) => name.endsWith('.sql')).sort().flatMap((name) => {
    const sql = fs.readFileSync(path.join(dir, name), 'utf8').replace(/--[^\n]*/g, '');
    return [...sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?["`[]?([a-zA-Z0-9_-]+)/gi)].map((match) => match[1]!);
  });
  return [...new Set(tables)];
}

export function readChangelog(folder: string): string | null {
  try {
    return fs.readFileSync(path.join(folder, 'CHANGELOG.md'), 'utf8').slice(0, CHANGELOG_LIMIT);
  } catch {
    return null;
  }
}

export function pluginDetails(folder: string, manifest: Manifest) {
  return {
    name: manifest.name,
    version: manifest.version,
    icon: manifest.icon ?? null,
    description: manifest.description ?? '',
    requires: manifest.requires,
    permissions: manifest.permissions,
    provides: {
      blocks: manifest.provides?.blocks ?? [],
      adminPages: manifest.provides?.adminPages ?? [],
      hooks: manifest.provides?.hooks ?? [],
      tables: declaredTables(folder),
    },
  };
}
