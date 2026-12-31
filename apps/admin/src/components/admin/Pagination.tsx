// PagePress v0.0.43 - 2026-12-31

import { Button } from '@/components/ui/button';
import { t } from '@/i18n';

export function Pagination({ page, totalPages, onChange }: { page: number; totalPages: number; onChange: (page: number) => void }) {
  if (totalPages <= 1) return null;
  return (
    <nav aria-label={t('Pagination')} className="flex items-center justify-between gap-2">
      <p className="text-sm text-muted-foreground">{t('Page {{page}} of {{totalPages}}', { page, totalPages })}</p>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onChange(page - 1)}>{t('Previous')}</Button>
        <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => onChange(page + 1)}>{t('Next')}</Button>
      </div>
    </nav>
  );
}
