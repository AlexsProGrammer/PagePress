// How the server is doing. Read once, and again on request

import { useQuery } from '@tanstack/react-query';
import { api } from '@/api';
import { formatFileSize } from '@/components/media/format';
import { ErrorState } from '@/components/admin/ErrorState';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { t } from '@/i18n';

function uptime(seconds: number): string {
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor(seconds / 3600) % 24;
  const minutes = Math.floor(seconds / 60) % 60;
  return days > 0 ? `${days} d ${hours} h` : `${hours} h ${minutes} min`;
}

export function ServerInfo() {
  const { data, error, refetch, isFetching } = useQuery({ queryKey: ['health'], queryFn: api.health.check });

  const rows = data?.memory ? [
    [t('Version'), data.version],
    [t('Database'), data.database.connected ? t('Connected') : t('Disconnected')],
    [t('Running for'), uptime(data.uptime)],
    [t('Memory'), formatFileSize(data.memory.rss)],
    [t('Heap'), `${formatFileSize(data.memory.heapUsed)} of ${formatFileSize(data.memory.heapTotal)}`],
  ] : [];

  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-4">
          <div>
            <CardTitle>{t('Server')}</CardTitle>
            <CardDescription>{t('Version, database and memory use')}</CardDescription>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => void refetch()} disabled={isFetching}>{t('Refresh')}</Button>
        </div>
      </CardHeader>
      <CardContent>
        {error && <ErrorState message={t('Failed to load the server data')} onRetry={() => void refetch()} />}
        <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="font-medium">{value}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}
