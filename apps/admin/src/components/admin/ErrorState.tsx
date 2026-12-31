import { CircleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { t } from '@/i18n';

/**
 * An error of a whole page or list. Errors of a field stand at the field, results of an action are a toast
 */
export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive p-4">
      <CircleAlert aria-hidden className="h-5 w-5 shrink-0 text-destructive" />
      <p className="min-w-0 flex-1 text-destructive">{message}</p>
      {onRetry && <Button type="button" variant="outline" size="sm" onClick={onRetry}>{t('Try again')}</Button>}
    </div>
  );
}
