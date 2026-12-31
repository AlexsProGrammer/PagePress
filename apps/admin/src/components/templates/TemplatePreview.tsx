// PagePress v0.0.32 - 2026-12-30
// A section template as the server renders it, scaled down

import { api } from '@/api';
import { t } from '@/i18n';

const SCALE = 0.25;

export function TemplatePreview({ id, name }: { id: string; name: string }) {
  return (
    <div className="h-36 overflow-hidden rounded-md border bg-white">
      {/* No allow-scripts: nothing in a template runs here */}
      <iframe
        title={t('Preview of {{name}}', { name: name })}
        src={api.sectionTemplates.previewUrl(id)}
        sandbox="allow-same-origin"
        loading="lazy"
        tabIndex={-1}
        className="pointer-events-none origin-top-left border-0"
        style={{ width: `${100 / SCALE}%`, height: `${100 / SCALE}%`, transform: `scale(${SCALE})` }}
      />
    </div>
  );
}
