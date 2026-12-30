// PagePress v0.0.37 - 2026-12-30
// Activity log viewer: filter by user, area and days, and open the object that a change touched

import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { api, type ActivityLogEntry, type User } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { Card, CardContent } from '@/components/ui/card';
import { toast } from 'sonner';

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
  const [logs, setLogs] = useState<ActivityLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [pagination, setPagination] = useState({ page: 1, limit: 30, total: 0, totalPages: 0 });
  const [actionFilter, setActionFilter] = useState('');
  const [areaFilter, setAreaFilter] = useState('');
  const [userFilter, setUserFilter] = useState('');
  const [rangeFilter, setRangeFilter] = useState('all');
  const [users, setUsers] = useState<User[]>([]);

  useEffect(() => {
    api.users.list({ limit: 100 }).then((res) => setUsers(res.users)).catch(() => setUsers([]));
  }, []);

  const fetchLogs = useCallback(async () => {
    try {
      const range = RANGES.find((r) => r.value === rangeFilter);
      const res = await api.activityLogs.list({
        page: pagination.page,
        limit: pagination.limit,
        action: actionFilter || undefined,
        entityType: areaFilter || undefined,
        userId: userFilter || undefined,
        ...dayRange(range?.days ?? null),
      });
      setLogs(res.logs);
      setPagination(res.pagination);
    } catch {
      toast.error('Failed to load activity logs');
    } finally {
      setLoading(false);
    }
  }, [pagination.page, pagination.limit, actionFilter, areaFilter, userFilter, rangeFilter]);

  useEffect(() => { fetchLogs(); }, [fetchLogs]);

  /** Changing a filter goes back to the first page */
  const filter = (set: (value: string) => void) => (value: string) => {
    set(value === 'all' ? '' : value);
    setPagination((p) => ({ ...p, page: 1 }));
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Activity Logs</h1>
        <p className="text-muted-foreground">
          What changed, and who changed it. Autosaves are not listed. Entries older than the retention set by the server are deleted.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Select value={rangeFilter} onValueChange={(v) => { setRangeFilter(v); setPagination((p) => ({ ...p, page: 1 })); }}>
          <SelectTrigger className="w-[170px]" aria-label="Time"><SelectValue /></SelectTrigger>
          <SelectContent>
            {RANGES.map((range) => <SelectItem key={range.value} value={range.value}>{range.label}</SelectItem>)}
          </SelectContent>
        </Select>

        <Select value={areaFilter || 'all'} onValueChange={filter(setAreaFilter)}>
          <SelectTrigger className="w-[190px]" aria-label="Area"><SelectValue placeholder="All areas" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All areas</SelectItem>
            {AREAS.map((area) => <SelectItem key={area.value} value={area.value}>{area.label}</SelectItem>)}
          </SelectContent>
        </Select>

        <Select value={userFilter || 'all'} onValueChange={filter(setUserFilter)}>
          <SelectTrigger className="w-[190px]" aria-label="User"><SelectValue placeholder="All users" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All users</SelectItem>
            {users.map((user) => <SelectItem key={user.id} value={user.id}>{user.username}</SelectItem>)}
          </SelectContent>
        </Select>

        <Select value={actionFilter || 'all'} onValueChange={filter(setActionFilter)}>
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
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Time</TableHead>
                <TableHead>User</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Object</TableHead>
                <TableHead>IP address</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center py-8 text-muted-foreground">Loading...</TableCell>
                </TableRow>
              ) : logs.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center py-8 text-muted-foreground">No activity found.</TableCell>
                </TableRow>
              ) : logs.map((log) => {
                const link = objectLink(log);
                const area = AREAS.find((a) => a.value === log.entityType)?.label ?? log.entityType;
                return (
                  <TableRow key={log.id}>
                    <TableCell className="text-sm text-muted-foreground whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString()}
                    </TableCell>
                    <TableCell className="font-medium">{log.username}</TableCell>
                    <TableCell>
                      <Badge variant={actionBadgeVariant(log.action)}>{log.action}</Badge>
                    </TableCell>
                    <TableCell>
                      {log.entityType && (
                        <span className="text-sm">
                          <span className="text-muted-foreground">{area}</span>
                          {log.entityName && (
                            <span>
                              {' — '}
                              {link ? <Link className="underline" to={link}>{log.entityName}</Link> : log.entityName}
                            </span>
                          )}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">{log.ipAddress}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {pagination.totalPages > 1 && (
        <div className="flex items-center justify-between">
          <p className="text-sm text-muted-foreground">
            Page {pagination.page} of {pagination.totalPages} ({pagination.total} entries)
          </p>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={pagination.page <= 1}
              onClick={() => setPagination(p => ({ ...p, page: p.page - 1 }))}>Previous</Button>
            <Button variant="outline" size="sm" disabled={pagination.page >= pagination.totalPages}
              onClick={() => setPagination(p => ({ ...p, page: p.page + 1 }))}>Next</Button>
          </div>
        </div>
      )}
    </div>
  );
}
