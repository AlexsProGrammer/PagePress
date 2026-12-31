import { useEffect, useRef, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useDocumentTitle } from '@/app/useDocumentTitle';

interface PageHeaderProps {
  title: string;
  description?: ReactNode;
  /** Buttons at the right */
  children?: ReactNode;
}

/**
 * The one heading of a page. It names the browser tab, and takes the focus after a change of page,
 * so that a screen reader reads where the user is now
 */
export function PageHeader({ title, description, children }: PageHeaderProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const { pathname, key } = useLocation();
  useDocumentTitle(title);

  // Not on the first load, where the focus belongs to the start of the document
  const navigated = key !== 'default';
  useEffect(() => {
    if (navigated) heading.current?.focus({ preventScroll: true });
  }, [pathname, navigated]);

  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="min-w-0">
        <h1 ref={heading} tabIndex={-1} className="rounded-sm text-3xl font-bold tracking-tight focus-visible:ring-2 focus-visible:ring-ring">
          {title}
        </h1>
        {description && <p className="text-muted-foreground">{description}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}
