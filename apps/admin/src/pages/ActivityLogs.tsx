// PagePress v0.0.43 - 2026-12-31
// Activity log viewer: filter by user, area and days, and open the object that a change touched

import { DataTable } from '@/components/admin/DataTable';
import { ErrorState } from '@/components/admin/ErrorState';
import { PageHeader } from '@/components/admin/PageHeader';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useAllUsers } from '@/api/users';
import { Pagination } from '@/components/admin/Pagination';
import { useListParams } from '@/hooks/useListParams';
import { errorMessage } from '@/lib/format';
import { Link } from 'react-router-dom';
import { api, type ActivityLogEntry } from '@/api';
import { Badge } from '@/components/ui/badge';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { Card, CardContent } from '@/components/ui/card';

const ACTION_COLORS: Record<string, string> = {
  login: 'default',
  logout: 'secondary',
  register: 'default',
  create: 'default',
  update: 'secondary',
  publish: 'default',
  delete: 'destructive',
  unlock: 'outline',
};

/** The areas of the log: the entity types the API writes */
const AREAS: Array<{ value: string; label: string }> = [
  { value: 'page', label: 'Pages and posts' },
  { value: 'template', label: 'Templates' },
  { value: 'global_element', label: 'Global elements' },
  { value: 'section_template', label: 'Section templates' },
  { value: 'media', label: 'Media' },
  { value: 'style_class', label: 'Style classes' },
  { value: 'theme', label: 'Theme' },
  { value: 'font', label: 'Fonts' },
  { value: 'settings', label: 'Settings' },
  { value: 'redirect', label: 'Redirects' },
  { value: 'backup', label: 'Backups' },
  { value: 'reset', label: 'Resets' },
  { value: 'user', label: 'Users' },
  { value: 'role', label: 'Roles' },
  { value: 'invite', label: 'Invites' },
];

/** Days back from today, counting today. "all" has no day filter */
const RANGES: Array<{ value: string; label: string; days: number | null }> = [
  { value: 'all', label: 'All time', days: null },
  { value: '1', label: 'Today', days: 1 },
  { value: '7', label: 'Last 7 days', days: 7 },
  { value: '30', label: 'Last 30 days', days: 30 },
  { value: '180', label: 'Last 180 days', days: 180 },
];

const DAY_MS = 24 * 60 * 60 * 1000;

function actionBadgeVariant(action: string): 'default' | 'secondary' | 'destructive' | 'outline' {
  for (const [key, variant] of Object.entries(ACTION_COLORS)) {
    if (action.includes(key)) return variant as 'default' | 'secondary' | 'destructive' | 'outline';
  }
  return 'outline';
}

/** Where the object of an entry can be seen. Null when there is nothing to open, or it was deleted */
function objectLink(log: ActivityLogEntry): string | null {
  if (log.action.endsWith('.delete') || log.action.endsWith('.revoke')) return null;
  const id = log.entityId;
  switch (log.entityType) {
    case 'page':
    case 'template':
      return id ? `/pages/${id}/edit` : null;
    case 'global_element':
      return id ? `/global-elements/${id}/edit` : null;
    case 'media':
      return '/media';
    case 'redirect':
      return '/redirects';
    case 'role':
      return '/roles';
    case 'user':
      return '/users';
    case 'settings':
    case 'reset':
    case 'backup':
      return '/settings';
    default:
      return null;
  }
}

/** The first and last day of a range, as YYYY-MM-DD in UTC */
function dayRange(days: number | null): { from?: string; to?: string } {
  if (days === null) return {};
  const today = new Date();
  const from = new Date(today.getTime() - (days - 1) * DAY_MS);
  return { from: from.toISOString().slice(0, 10), to: today.toISOString().slice(0, 10) };
}

export function ActivityLogsPage() {
  // The filters are part of the address
  const list = useListParams();
  const rangeFilter = list.get('range');
  const areaFilter = list.get('area', '');
  const userFilter = list.get('user', '');
  const actionFilter = list.get('action', '');
  const users = useAllUsers(true).data?.users ?? [];

  const params = {
    page: list.page,
    limit: 30,
    action: actionFilter || undefined,
    entityType: areaFilter || undefined,
    userId: userFilter || undefined,
    ...dayRange(RANGES.find((r) => r.value === rangeFilter)?.days ?? null),
  };
  const query = useQuery({
    queryKey: ['activity-logs', params],
    queryFn: ({ signal }) => api.activityLogs.list(params, signal),
    placeholderData: keepPreviousData,
  });
  const logs = query.data?.logs ?? [];
  const pagination = query.data?.pagination;

  const filter = (key: string) => (value: string) => list.set({ [key]: value === 'all' ? null : value });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Activity Logs"
        description="What changed, and who changed it. Autosaves are not listed. Entries older than the retention set by the server are deleted."
      />

      {query.error && <ErrorState message={errorMessage(query.error, 'Failed to load activity logs')} onRetry={() => void query.refetch()} />}

      <div className="flex flex-wrap items-center gap-3">
        <Select value={rangeFilter} onValueChange={filter('range')}>
          <SelectTrigger className="w-[170px]" aria-label="Time"><SelectValue /></SelectTrigger>
          <SelectContent>
            {RANGES.map((range) => <SelectItem key={range.value} value={range.value}>{range.label}</SelectItem>)}
          </SelectContent>
        </Select>

        <Select value={areaFilter || 'all'} onValueChange={filter('area')}>
          <SelectTrigger className="w-[190px]" aria-label="Area"><SelectValue placeholder="All areas" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All areas</SelectItem>
            {AREAS.map((area) => <SelectItem key={area.value} value={area.value}>{area.label}</SelectItem>)}
          </SelectContent>
        </Select>

        <Select value={userFilter || 'all'} onValueChange={filter('user')}>
          <SelectTrigger className="w-[190px]" aria-label="User"><SelectValue placeholder="All users" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All users</SelectItem>
            {users.map((user) => <SelectItem key={user.id} value={user.id}>{user.username}</SelectItem>)}
          </SelectContent>
        </Select>

        <Select value={actionFilter || 'all'} onValueChange={filter('action')}>
          <SelectTrigger className="w-[160px]" aria-label="Action"><SelectValue placeholder="All actions" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All actions</SelectItem>
            <SelectItem value="login">Login</SelectItem>
            <SelectItem value="logout">Logout</SelectItem>
            <SelectItem value="create">Create</SelectItem>
            <SelectItem value="update">Update</SelectItem>
            <SelectItem value="publish">Publish</SelectItem>
            <SelectItem value="delete">Delete</SelectItem>
            <SelectItem value="reset">Reset</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <Card>
        <CardContent className="p-0">
          <DataTable<ActivityLogEntry>
            rows={logs}
            rowKey={(log) => log.id}
            loading={query.isPending}
            empty="No activity found."
            columns={[
              {
                id: 'time', header: 'Time', className: 'whitespace-nowrap text-sm text-muted-foreground',
                cell: (log) => new Date(log.createdAt).toLocaleString(),
              },
              { id: 'user', header: 'User', className: 'font-medium', cell: (log) => log.username },
              { id: 'action', header: 'Action', cell: (log) => <Badge variant={actionBadgeVariant(log.action)}>{log.action}</Badge> },
              {
                id: 'object', header: 'Object',
                cell: (log) => {
                  if (!log.entityType) return null;
                  const link = objectLink(log);
                  const area = AREAS.find((a) => a.value === log.entityType)?.label ?? log.entityType;
                  return (
                    <span className="text-sm">
                      <span className="text-muted-foreground">{area}</span>
                      {log.entityName && (
                        <span>
                          {' — '}
                          {link ? <Link className="underline" to={link}>{log.entityName}</Link> : log.entityName}
                        </span>
                      )}
                    </span>
                  );
                },
              },
              { id: 'ip', header: 'IP address', className: 'font-mono text-xs text-muted-foreground', cell: (log) => log.ipAddress },
            ]}
          />
        </CardContent>
      </Card>

      <Pagination page={list.page} totalPages={pagination?.totalPages ?? 0} onChange={(page) => list.set({ page: String(page) })} />
    </div>
  );
}
