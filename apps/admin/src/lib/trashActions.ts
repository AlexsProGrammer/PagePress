// PagePress v0.0.43 - 2026-12-31
// The "Undo" that comes with every move to the trash

import { toast } from 'sonner';
import type { QueryClient } from '@tanstack/react-query';
import type { TrashRef } from '@pagepress/types';
import { api, ApiError } from '@/api';
import { errorMessage } from './format';
import { t } from '@/i18n';

const UNDO_MS = 10_000;

export function toastTrashed(message: string, items: TrashRef[], client: QueryClient): void {
  toast.success(message, {
    duration: UNDO_MS,
    action: {
      label: t('Undo'),
      onClick: () => {
        api.trash.restore(items)
          .then(() => toast.success(t('Restored')))
          .catch((error: unknown) => toast.error(
            error instanceof ApiError && error.status === 409
              ? t('The address is taken in the meantime. Restore it from the trash and choose a new one')
              : errorMessage(error, t('Could not restore')),
          ))
          .finally(() => void client.invalidateQueries());
      },
    },
  });
}
