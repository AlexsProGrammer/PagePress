import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

/** What a list shows without entries. `children` is the action that fills it */
export function EmptyState({ icon: Icon, title, children }: { icon?: LucideIcon; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-8 text-center text-muted-foreground">
      {Icon && <Icon aria-hidden className="h-8 w-8" />}
      <p>{title}</p>
      {children}
    </div>
  );
}
