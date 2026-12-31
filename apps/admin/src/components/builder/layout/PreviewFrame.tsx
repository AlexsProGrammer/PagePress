// The preview: the draft as the public site renders it, in a frame of the chosen screen size

import { useEffect, useState } from 'react';
import { documentsOf, kindOf } from '@/api';
import { useBuilderStore } from '@/stores/builder';
import { useBuilderContext } from '../context';
import { useDynamicDataStore } from '../dynamic/dynamicDataStore';
import { useBreakpointStore } from '../responsive/breakpointStore';
import { useBreakpointWidths } from '../global/useTheme';
import { getCanvasHeight, getCanvasWidth } from '../responsive/DeviceFrame';
import { t } from '@/i18n';

export function PreviewFrame() {
  const { page, save } = useBuilderContext();
  const viewer = useBuilderStore((s) => s.previewViewer);
  const exampleId = useDynamicDataStore((s) => s.exampleId);
  const zoom = useBuilderStore((s) => s.zoom);
  const { currentBreakpoint, previewOrientation } = useBreakpointStore();
  const widths = useBreakpointWidths();
  const [state, setState] = useState<'saving' | 'ready' | 'failed'>('saving');

  // The frame shows what the server has
  useEffect(() => {
    let cancelled = false;
    void save({ silent: true }).then((saved) => {
      if (!cancelled) setState(saved ? 'ready' : 'failed');
    });
    return () => { cancelled = true; };
  }, [save]);

  const documents = documentsOf(kindOf(page));
  const device = getCanvasWidth(currentBreakpoint, previewOrientation);
  const width = currentBreakpoint === 'desktop'
    ? '100%'
    : previewOrientation === 'portrait' ? Math.min(device, widths[currentBreakpoint]) : device;

  return (
    <div className="flex min-h-0 flex-1 justify-center overflow-auto bg-muted/50 p-4">
      {state === 'failed' && <p role="alert" className="self-center text-sm text-destructive">{t('The draft could not be saved, so there is nothing new to show.')}</p>}
      {state === 'saving' && <p role="status" className="self-center text-sm text-muted-foreground">{t('Preparing the preview...')}</p>}
      {state === 'ready' && (
        <iframe
          title={t('Preview')}
          // Without scripts: the frame has the session of the admin
          sandbox="allow-same-origin"
          // Only a template is shown with another entry
          src={documents.previewUrl(page.id, undefined, viewer, page.type === 'template' ? exampleId ?? undefined : undefined)}
          className="shrink-0 border bg-white shadow-lg"
          style={{
            width,
            height: currentBreakpoint === 'desktop' ? '100%' : getCanvasHeight(currentBreakpoint, previewOrientation),
            zoom: zoom / 100,
          }}
        />
      )}
    </div>
  );
}
