// Many files at once: each one reports its own result, and one failure does not stop the others

import { describe, expect, it } from 'vitest';
import { runUploads } from './uploads';

function file(name: string): File {
  return new File(['x'], name, { type: 'image/jpeg' });
}

describe('runUploads', () => {
  it('sends 20 files at once, one of them invalid: 19 arrive and one shows its error', async () => {
    const files = Array.from({ length: 20 }, (_, index) => file(`photo-${index}.jpg`));
    const states = new Map<number, { status?: string; error?: string }>();

    const result = await runUploads(
      files,
      async (sent) => {
        if (sent.name === 'photo-7.jpg') throw new Error('File type not allowed: the content is not a supported image');
      },
      (index, change) => states.set(index, { ...states.get(index), ...change }),
    );

    expect(result).toEqual({ uploaded: 19, failed: 1 });
    expect(states.get(7)).toMatchObject({ status: 'failed', error: 'File type not allowed: the content is not a supported image' });
    for (let index = 0; index < 20; index++) {
      if (index !== 7) expect(states.get(index)?.status).toBe('done');
    }
  });

  it('never has more uploads in flight than the limit', async () => {
    let inFlight = 0;
    let most = 0;
    await runUploads(
      Array.from({ length: 10 }, (_, index) => file(`${index}.jpg`)),
      async () => {
        inFlight++;
        most = Math.max(most, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 2));
        inFlight--;
      },
      () => {},
      3,
    );
    expect(most).toBe(3);
  });

  it('passes the progress of a file to its report', async () => {
    const reported: number[] = [];
    await runUploads(
      [file('one.jpg')],
      async (_sent, onProgress) => {
        onProgress(0.5);
        onProgress(0.9);
      },
      (_index, change) => {
        if (change.progress !== undefined) reported.push(change.progress);
      },
    );
    expect(reported).toEqual([0, 0.5, 0.9, 1]);
  });

  it('does nothing for an empty list', async () => {
    expect(await runUploads([], async () => {}, () => {})).toEqual({ uploaded: 0, failed: 0 });
  });
});
