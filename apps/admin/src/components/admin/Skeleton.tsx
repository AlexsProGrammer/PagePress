import { cn } from '@/lib/utils';
import { t } from '@/i18n';

/** A grey block in the place of content that is still loading */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn('animate-pulse rounded-md bg-muted', className)} />;
}

export function ListSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div role="status" aria-label={t('Loading')} className="space-y-3 p-4">
      {Array.from({ length: rows }, (_, row) => <Skeleton key={row} className="h-8 w-full" />)}
    </div>
  );
}

export function FormSkeleton({ fields = 4 }: { fields?: number }) {
  return (
    <div role="status" aria-label={t('Loading')} className="space-y-6">
      {Array.from({ length: fields }, (_, field) => (
        <div key={field} className="space-y-2">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-10 w-full" />
        </div>
      ))}
    </div>
  );
}
