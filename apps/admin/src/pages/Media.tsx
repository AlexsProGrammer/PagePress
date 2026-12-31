// Media library page: upload, search, folders, details and deletion. The same library is in the builder's picker

import { useSearchParams } from 'react-router-dom';
import { MediaLibrary } from '@/components/media/MediaLibrary';
import { PageHeader } from '@/components/admin/PageHeader';
import { t } from '@/i18n';

export function MediaPage() {
  const search = useSearchParams()[0].get('search') ?? '';
  return (
    <div className="space-y-6">
      <PageHeader title={t('Media Library')} description={t('Upload and organise images, videos, audio and documents. Drop files anywhere on this page')} />
      {/* A new search from the command palette starts the library anew */}
      <MediaLibrary key={search} mode="manage" initialSearch={search} />
    </div>
  );
}
