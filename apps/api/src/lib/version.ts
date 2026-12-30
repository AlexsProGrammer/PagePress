// PagePress v0.0.40 - 2026-12-31
// The one version number, from the package.json in the root of the repository (or of the image)

import { readFileSync } from 'fs';

// Three folders up from src/lib and from dist/lib
const manifest = JSON.parse(readFileSync(new URL('../../../../package.json', import.meta.url), 'utf8')) as { version: string };

export const APP_VERSION: string = manifest.version;
