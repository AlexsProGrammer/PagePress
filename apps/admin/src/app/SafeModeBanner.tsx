// A warning on every screen while the server runs without plugins and custom scripts

import { useQuery } from '@tanstack/react-query';
import { healthApi } from '@/api/health';
import { t } from '@/i18n';

export function SafeModeBanner() {
  const health = useQuery({ queryKey: ['health', 'safe-mode'], queryFn: healthApi.check, staleTime: 5 * 60_000 });
  if (!health.data?.safeMode) return null;
  return (
    <p role="alert" className="mb-4 rounded-md border border-destructive p-3 text-sm">
      {t('Safe mode is on: no plugin and no custom script runs. Remove PAGEPRESS_SAFE_MODE and restart the server when the problem is fixed.')}
    </p>
  );
}
