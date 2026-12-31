// PagePress v0.0.35 - 2026-12-30
// Makes the WebP versions of images that were uploaded before versions existed.
//
//   pnpm --filter api media:variants             dry run: only print what would be made
//   pnpm --filter api media:variants --write     make the versions and record them
//
// DATABASE_URL selects the database, as for the server. Files are only added, never changed.

import * as path from 'path';
import { eq } from 'drizzle-orm';
import { MEDIA_VARIANT_WIDTHS, mediaKindOf, type MediaVariant } from '@pagepress/types';
import { db, getPrivateUploadsDir, getUploadsDir, initializeDatabase, closeDatabase } from '../lib/db.js';
import { media } from '../lib/schema.js';
import { createVariants, photoSize, variantFilename, baseNameOf } from '../lib/media-files.js';
import { refreshMediaCache } from '../lib/media-library.js';

const PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/** The widths that are still missing for an image, given the versions it has */
function missingWidths(width: number, variants: MediaVariant[]): number[] {
  const have = new Set(variants.map((variant) => variant.width));
  return MEDIA_VARIANT_WIDTHS.filter((candidate) => candidate < width && !have.has(candidate));
}

async function main(): Promise<void> {
  const write = process.argv.includes('--write');
  await initializeDatabase();

  let checked = 0;
  let changed = 0;
  let failed = 0;

  for (const row of await db.select().from(media)) {
    if (mediaKindOf(row.mimeType) !== 'image' || !PHOTO_TYPES.has(row.mimeType)) continue;
    checked++;

    const dir = row.access ? getPrivateUploadsDir() : getUploadsDir();
    const source = path.join(dir, row.filename);
    try {
      const size = row.width && row.height ? { width: row.width, height: row.height } : await photoSize(source);
      if (!size) {
        console.warn(`skip ${row.filename}: the size cannot be read`);
        continue;
      }

      const missing = missingWidths(size.width, row.variants ?? []);
      const sizeKnown = row.width !== null && row.height !== null;
      if (missing.length === 0 && sizeKnown) continue;

      const names = missing.map((width) => `${row.filename} -> ${variantFilename(baseNameOf(row.filename), width)}`);
      console.log(`${write ? 'make' : 'would make'} ${missing.length} version(s) of ${row.filename} (${size.width}px wide)`);
      names.forEach((name) => console.log(`  ${name}`));
      changed++;
      if (!write) continue;

      const made = missing.length > 0
        ? await createVariants({ source, base: baseNameOf(row.filename), dir, originalWidth: size.width })
        : [];
      const variants = [...(row.variants ?? []), ...made];
      await db.update(media).set({
        variants,
        width: size.width,
        height: size.height,
      }).where(eq(media.id, row.id));
    } catch (error) {
      failed++;
      console.error(`failed ${row.filename}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  if (write) await refreshMediaCache();
  console.log(
    `${checked} photo(s) checked, ${changed} ${write ? 'changed' : 'would change'}, ${failed} failed`
    + (write ? '' : '. Run with --write to make the changes'),
  );
  closeDatabase();
  if (failed > 0) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error);
  closeDatabase();
  process.exitCode = 1;
});
