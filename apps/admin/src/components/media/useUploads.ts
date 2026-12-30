// PagePress v0.0.35 - 2026-12-30
// The upload queue of the library: each file has its own progress and its own error

import { useCallback, useState } from 'react';
import { api } from '@/lib/api';
import { runUploads } from './uploads';

export interface UploadItem {
  key: string;
  name: string;
  status: 'waiting' | 'uploading' | 'done' | 'failed';
  progress: number;
  error?: string;
}

export function useUploads(onFinished: () => Promise<void> | void) {
  const [items, setItems] = useState<UploadItem[]>([]);

  const start = useCallback(async (files: File[], fields: { folderId?: string } = {}) => {
    if (files.length === 0) return;
    const stamp = Date.now();
    const keys = files.map((_file, index) => `${stamp}-${index}`);
    setItems((current) => [
      ...current,
      ...files.map((file, index) => ({ key: keys[index]!, name: file.name, status: 'waiting' as const, progress: 0 })),
    ]);

    await runUploads(
      files,
      (file, onProgress) => api.media.upload(file, fields, onProgress),
      (index, change) => setItems((current) => current.map((item) => (
        item.key === keys[index] ? { ...item, ...change } : item
      ))),
    );
    await onFinished();
  }, [onFinished]);

  /** Removes the finished and failed entries; the ones still running stay */
  const dismiss = useCallback(() => {
    setItems((current) => current.filter((item) => item.status === 'uploading' || item.status === 'waiting'));
  }, []);

  return { items, start, dismiss };
}
