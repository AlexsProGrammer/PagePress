import { t } from '@/i18n';

// PagePress v0.0.35 - 2026-12-30
// Uploads many files with a few at a time. One file that fails does not stop the others

export type UploadStatus = 'waiting' | 'uploading' | 'done' | 'failed';

export interface UploadChange {
  status?: UploadStatus;
  progress?: number;
  error?: string;
}

/** A few files at once: enough to be quick, few enough not to flood the server */
export const UPLOAD_CONCURRENCY = 3;

function messageOf(error: unknown): string {
  return error instanceof Error && error.message ? error.message : t('The upload failed');
}

/**
 * Sends every file with `send`, at most `concurrency` at a time. `report` is told about each file's
 * progress and outcome, by its position in `files`. Resolves with the counts once all are settled
 */
export async function runUploads(
  files: readonly File[],
  send: (file: File, onProgress: (fraction: number) => void) => Promise<unknown>,
  report: (index: number, change: UploadChange) => void,
  concurrency = UPLOAD_CONCURRENCY,
): Promise<{ uploaded: number; failed: number }> {
  let next = 0;
  let uploaded = 0;
  let failed = 0;

  const worker = async () => {
    while (next < files.length) {
      const index = next++;
      report(index, { status: 'uploading', progress: 0 });
      try {
        await send(files[index]!, (progress) => report(index, { progress }));
        uploaded++;
        report(index, { status: 'done', progress: 1 });
      } catch (error) {
        failed++;
        report(index, { status: 'failed', error: messageOf(error) });
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(Math.max(1, concurrency), files.length) }, worker));
  return { uploaded, failed };
}
