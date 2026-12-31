// Runs before the database is opened. When the last start failed in the middle of a plugin, the
// marker says so: the backup made before is restored and the old version of the plugin is put back

import * as fs from 'fs';
import { z } from 'zod';
import { backupFile, currentBackupPaths, restoreBackup } from '../backup.js';
import { failureFile, markerFile, pluginDir, PLUGIN_ID, previousDir } from './paths.js';

export const markerSchema = z.strictObject({
  id: z.string().regex(PLUGIN_ID),
  op: z.enum(['activate', 'update']).optional(),
  from: z.string().optional(),
  /** Name of the backup made before the operation */
  backup: z.string().optional(),
  /** Set when the plugin failed with an error. Without it, the server crashed */
  error: z.string().optional(),
});
export type Marker = z.infer<typeof markerSchema>;

export function writeMarker(marker: Marker): void {
  fs.writeFileSync(markerFile(), JSON.stringify(marker));
}

export function clearMarker(): void {
  fs.rmSync(markerFile(), { force: true });
}

export interface Failure extends Marker {
  error: string;
  restored: boolean;
}

export function readFailure(): Failure | null {
  try {
    const raw = JSON.parse(fs.readFileSync(failureFile(), 'utf8')) as unknown;
    return markerSchema.extend({ error: z.string(), restored: z.boolean() }).parse(raw);
  } catch {
    return null;
  }
}

export async function recoverPlugins(log: (message: string) => void = console.warn): Promise<void> {
  if (!fs.existsSync(markerFile())) return;

  let marker: Marker;
  try {
    marker = markerSchema.parse(JSON.parse(fs.readFileSync(markerFile(), 'utf8')));
  } catch {
    log('The plugin marker is damaged and was removed');
    clearMarker();
    return;
  }

  let error = marker.error ?? 'The server crashed while this plugin was starting';
  let restored = false;

  if (marker.backup) {
    try {
      const paths = currentBackupPaths();
      await restoreBackup(backupFile(paths, marker.backup), paths);
      restored = true;
      log(`Plugin "${marker.id}" failed, the backup ${marker.backup} was restored`);
    } catch (cause) {
      error += `. Restoring the backup ${marker.backup} failed: ${String(cause)}`;
      log(error);
    }
  }

  // The old code goes back into place
  if (marker.op === 'update' && fs.existsSync(previousDir(marker.id))) {
    fs.rmSync(pluginDir(marker.id), { recursive: true, force: true });
    fs.renameSync(previousDir(marker.id), pluginDir(marker.id));
  }

  fs.writeFileSync(failureFile(), JSON.stringify({ ...marker, error, restored }));
  clearMarker();
}
