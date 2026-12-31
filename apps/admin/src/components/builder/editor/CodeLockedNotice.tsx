// PagePress v0.0.23 - 2026-12-30
// Why a code field is read-only

import { Lock } from 'lucide-react';
import { t } from '@/i18n';

export function CodeLockedNotice() {
  return (
    <div className="flex items-start gap-2 p-3 bg-muted rounded-lg">
      <Lock className="h-4 w-4 shrink-0 mt-0.5 text-muted-foreground" />
      <p className="text-xs text-muted-foreground">
        {t('Read-only. You need the “Write custom code” permission to change code.')}
      </p>
    </div>
  );
}
