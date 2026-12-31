import type { ReactNode } from 'react';
import { useApplyTheme } from '@/app/theme';
import { useDocumentTitle } from '@/app/useDocumentTitle';
import { t } from '@/i18n';

/** The frame of the pages before logging in: setup, login and register */
export function AuthLayout({ title, heading, description, children }: {
  /** For the browser tab */
  title: string;
  heading: string;
  description: string;
  children: ReactNode;
}) {
  useApplyTheme();
  useDocumentTitle(title);
  return (
    <main className="flex min-h-screen items-center justify-center bg-muted p-4">
      <div className="w-full max-w-md">
        <div className="rounded-2xl border bg-card p-6 text-card-foreground shadow-xl sm:p-8">
          <div className="mb-8 text-center">
            <h1 className="text-3xl font-bold">{heading}</h1>
            <p className="mt-2 text-muted-foreground">{description}</p>
          </div>
          {children}
        </div>
        <p className="mt-6 text-center text-sm text-muted-foreground">
          {t('PagePress v{{__APP_VERSION__}} • Self-hosted Website Builder', { __APP_VERSION__ })}
        </p>
      </div>
    </main>
  );
}
