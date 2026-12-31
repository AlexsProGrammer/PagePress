// How the server is doing. Read once, and again on request

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { formatFileSize } from '@/components/media/format';
import { ErrorState } from '@/components/admin/ErrorState';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

function uptime(seconds: number): string {
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor(seconds / 3600) % 24;
  const minutes = Math.floor(seconds / 60) % 60;
  return days > 0 ? `${days} d ${hours} h` : `${hours} h ${minutes} min`;
}

export function ServerInfo() {
  const { data, error, refetch, isFetching } = useQuery({ queryKey: ['health'], queryFn: api.health.check });

  const rows = data?.memory ? [
    ['Version', data.version],
    ['Database', data.database.connected ? 'Connected' : 'Disconnected'],
    ['Running for', uptime(data.uptime)],
    ['Memory', formatFileSize(data.memory.rss)],
    ['Heap', `${formatFileSize(data.memory.heapUsed)} of ${formatFileSize(data.memory.heapTotal)}`],
  ] : [];

  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-4">
          <div>
            <CardTitle>Server</CardTitle>
            <CardDescription>Version, database and memory use</CardDescription>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => void refetch()} disabled={isFetching}>Refresh</Button>
        </div>
      </CardHeader>
      <CardContent>
        {error && <ErrorState message="Failed to load the server data" onRetry={() => void refetch()} />}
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
