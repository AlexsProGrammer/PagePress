// Which plugins can load, in the order of their dependencies

import semver from 'semver';
import type { Manifest } from './manifest.js';

export interface Order {
  /** Every plugin after the ones it needs */
  load: Manifest[];
  /** Why the others cannot load */
  refused: Map<string, string>;
}

/** Why a plugin does not fit this PagePress and the plugins around it, or null */
export function unmetRequirement(manifest: Manifest, appVersion: string, available: ReadonlyMap<string, Manifest>): string | null {
  const { pagepress, plugins = {} } = manifest.requires;
  if (pagepress && !semver.satisfies(appVersion, pagepress)) {
    return `Needs PagePress ${pagepress}, this is ${appVersion}`;
  }
  for (const [needed, wanted] of Object.entries(plugins)) {
    const found = available.get(needed);
    if (!found) return `Needs the plugin "${needed}", which is not active`;
    if (!semver.satisfies(found.version, wanted)) return `Needs "${needed}" ${wanted}, version ${found.version} is installed`;
  }
  return null;
}

export function loadOrder(manifests: readonly Manifest[], appVersion: string): Order {
  const refused = new Map<string, string>();
  const load: Manifest[] = [];
  const placed = new Map<string, Manifest>();
  const all = new Map(manifests.map((manifest) => [manifest.id, manifest]));
  let waiting = [...manifests].sort((a, b) => a.id.localeCompare(b.id));

  // Take whatever has all it needs, until nothing moves
  for (let moved = true; moved;) {
    moved = false;
    for (const manifest of waiting) {
      if (unmetRequirement(manifest, appVersion, placed) !== null) continue;
      load.push(manifest);
      placed.set(manifest.id, manifest);
      moved = true;
    }
    waiting = waiting.filter((manifest) => !placed.has(manifest.id));
  }

  for (const manifest of waiting) {
    const reason = unmetRequirement(manifest, appVersion, all);
    // Everything it needs is there, so they need each other in a circle, or one of them cannot load
    refused.set(manifest.id, reason ?? `Its dependencies cannot load, or depend on each other in a circle: ${Object.keys(manifest.requires.plugins ?? {}).join(', ')}`);
  }
  return { load, refused };
}
