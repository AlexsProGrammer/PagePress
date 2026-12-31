// PagePress v0.0.43 - 2026-12-31
// The "Undo" that comes with every move to the trash

import { toast } from 'sonner';
import type { QueryClient } from '@tanstack/react-query';
import type { TrashRef } from '@pagepress/types';
import { api, ApiError } from '@/api';
import { errorMessage } from './format';

const UNDO_MS = 10_000;

export function toastTrashed(message: string, items: TrashRef[], client: QueryClient): void {
  toast.success(message, {
    duration: UNDO_MS,
    action: {
      label: 'Undo',
      onClick: () => {
        api.trash.restore(items)
          .then(() => toast.success('Restored'))
          .catch((error: unknown) => toast.error(
            error instanceof ApiError && error.status === 409
              ? 'The address is taken in the meantime. Restore it from the trash and choose a new one'
              : errorMessage(error, 'Could not restore'),
          ))
          .finally(() => void client.invalidateQueries());
      },
    },
  });
}
