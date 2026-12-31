// Below 1024 px there is no room to build: the preview and the page settings stay within reach

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { api, type Page } from '@/api';
import { PageSettingsSheet } from '@/components/pages/PageSettingsSheet';
import { useCan } from '@/hooks/useCan';

export function SmallScreen({ page }: { page: Page }) {
  const [settings, setSettings] = useState(false);
  const canUpdate = useCan('pages.update');
  const documents = page.type === 'global' ? api.globalElements : api.pages;

  return (
    <div className="flex h-screen flex-col items-center justify-center gap-4 p-6 text-center lg:hidden">
      <h1 className="text-lg font-semibold">Please use a larger screen</h1>
      <p className="max-w-sm text-sm text-muted-foreground">The builder needs a window of at least 1024 px.</p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button asChild>
          <a href={documents.previewUrl(page.id)} target="_blank" rel="noreferrer">Preview</a>
        </Button>
        {page.type !== 'global' && canUpdate && (
          <Button variant="outline" onClick={() => setSettings(true)}>Page settings</Button>
        )}
      </div>
      {settings && <PageSettingsSheet page={page} onClose={() => setSettings(false)} />}
    </div>
  );
}
