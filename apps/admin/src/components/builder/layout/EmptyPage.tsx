// What an empty page offers: a section, a template or nothing

import { useState } from 'react';
import { useEditor } from '@craftjs/core';
import { FilePlus2, LayoutDashboard, LayoutTemplate } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useBuilderStore } from '@/stores/builder';
import { useBuilderLayoutStore } from '@/stores/builderLayout';
import { SECTION_LAYOUTS } from '../blocks/catalog';
import { useInsertBlock } from '../blocks/insert';
import { t } from '@/i18n';

export function EmptyPage() {
  const loaded = useBuilderStore((s) => s.savedContent !== null);
  const isPreview = useBuilderStore((s) => s.isPreviewMode);
  const { empty } = useEditor((state) => ({ empty: state.nodes.ROOT?.data.nodes.length === 0 }));
  const insert = useInsertBlock();
  const [step, setStep] = useState<'start' | 'layouts' | 'blank'>('start');

  if (!loaded || isPreview || !empty || step === 'blank') return null;

  return (
    <div role="group" aria-label={t('Start this page')} className="absolute inset-x-4 top-16 z-30 mx-auto max-w-md rounded-lg border bg-background p-5 text-center shadow-lg">
      {step === 'start' ? (
        <>
          <p className="mb-4 font-medium">{t('This page is empty. How do you want to start?')}</p>
          <div className="flex flex-col gap-2">
            <Button onClick={() => setStep('layouts')}>
              <LayoutDashboard className="mr-2 size-4" aria-hidden="true" />{t('Start with a section')}
            </Button>
            <Button variant="outline" onClick={() => useBuilderLayoutStore.setState({ panel: 'templates' })}>
              <LayoutTemplate className="mr-2 size-4" aria-hidden="true" />{t('Choose a template')}
            </Button>
            <Button variant="ghost" onClick={() => setStep('blank')}>
              <FilePlus2 className="mr-2 size-4" aria-hidden="true" />{t('Blank')}
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="mb-4 font-medium">{t('Choose the columns')}</p>
          <div className="grid grid-cols-2 gap-2">
            {SECTION_LAYOUTS.map((block) => (
              <Button key={block.id} variant="outline" onClick={() => { setStep('start'); insert(block, { parentId: 'ROOT', index: 0 }); }}>
                {block.label.replace('Section: ', '')}
              </Button>
            ))}
          </div>
          <Button variant="ghost" size="sm" className="mt-3" onClick={() => setStep('start')}>{t('Back')}</Button>
        </>
      )}
    </div>
  );
}
