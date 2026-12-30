// PagePress v0.0.35 - 2026-12-30
// Media library page: upload, search, folders, details and deletion. The same library is in the builder's picker

import { MediaLibrary } from '@/components/media/MediaLibrary';

export function MediaPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Media Library</h1>
        <p className="text-muted-foreground">
          Upload and organise images, videos, audio and documents. Drop files anywhere on this page
        </p>
      </div>
      <MediaLibrary mode="manage" />
    </div>
  );
}
