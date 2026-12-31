// What the import map of index.html hands to plugins. Set before the first script of a plugin is loaded

import * as React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import { toast } from 'sonner';
import * as zod from 'zod';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { DataTable } from '@/components/admin/DataTable';
import { EmptyState } from '@/components/admin/EmptyState';
import { ErrorState } from '@/components/admin/ErrorState';
import { FormSection } from '@/components/admin/FormSection';
import { PageHeader } from '@/components/admin/PageHeader';
import { Pagination } from '@/components/admin/Pagination';
import { SaveBar } from '@/components/admin/SaveBar';
import { ListSkeleton } from '@/components/admin/Skeleton';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { MediaField } from './MediaField';
import { addTranslations, adminLanguage, t } from '@/i18n';

export const sdk = {
  Button, ConfirmDialog, DataTable, EmptyState, ErrorState, FormSection, Input, ListSkeleton, MediaField, PageHeader,
  Pagination, SaveBar, toast,
  addTranslations, adminLanguage, t,
  defineAdminPlugin: <T>(plugin: T): T => plugin,
};

export function exposeHost(): void {
  Object.assign(globalThis, {
    // The default export of React has every name; the namespace of an import may only have `default`
    __pagepress: { react: (React as { default?: unknown }).default ?? React, jsxRuntime, sdk, zod },
  });
}
