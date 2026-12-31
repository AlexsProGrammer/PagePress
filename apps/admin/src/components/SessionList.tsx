// PagePress v0.0.28 - 2026-12-30
// The sessions of the current user, on the profile page

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, type SessionInfo } from '@/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { t, dateLocale } from '@/i18n';

/** Profile.tsx refreshes this after a password change */
const SESSIONS_KEY = ['sessions'];

/** A short name such as "Firefox on Linux". The full string is shown as a tooltip */
function describeUserAgent(userAgent: string | null): string {
  if (!userAgent) return t('Unknown device');
  // Order matters: most browsers also claim to be the ones after them
  const browser = [
    ['Edg', 'Edge'], ['OPR', 'Opera'], ['Firefox', 'Firefox'], ['Chrome', 'Chrome'], ['Safari', 'Safari'],
  ].find(([mark]) => userAgent.includes(mark!))?.[1];
  const system = [
    ['Android', 'Android'], ['iPhone', 'iPhone'], ['iPad', 'iPad'],
    ['Windows', 'Windows'], ['Mac OS', 'macOS'], ['Linux', 'Linux'],
  ].find(([mark]) => userAgent.includes(mark!))?.[1];

  if (!browser) return system ?? userAgent.slice(0, 60);
  return system ? `${browser} on ${system}` : browser;
}

export function SessionList() {
  const queryClient = useQueryClient();
  const { data, error } = useQuery({
    queryKey: SESSIONS_KEY,
    queryFn: async () => (await api.auth.sessions()).sessions,
  });

  const mutation = useMutation({
    mutationFn: async (session: SessionInfo | 'others') => {
      if (session === 'others') await api.auth.endOtherSessions();
      else await api.auth.endSession(session.id);
    },
    onSuccess: () => toast.success(t('Logged out')),
    onError: (err) => toast.error(err.message),
    onSettled: () => queryClient.invalidateQueries({ queryKey: SESSIONS_KEY }),
  });

  const sessions = data ?? [];

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Active Sessions')}</CardTitle>
        <CardDescription>{t('Where your account is logged in.')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && <p className="text-sm text-destructive">{error.message}</p>}
        <ul className="divide-y">
          {sessions.map((session) => (
            <li key={session.id} className="flex items-center justify-between gap-4 py-2 text-sm">
              <div>
                <p className="font-medium" title={session.userAgent ?? undefined}>
                  {describeUserAgent(session.userAgent)}
                </p>
                <p className="text-xs text-muted-foreground">
                  {session.ipAddress ?? t('Unknown address')}{' '}{t('· since')}{' '}{new Date(session.createdAt).toLocaleString(dateLocale)}
                </p>
              </div>
              {session.current ? (
                <Badge variant="secondary">{t('This session')}</Badge>
              ) : (
                <Button variant="outline" size="sm" disabled={mutation.isPending} onClick={() => mutation.mutate(session)}>
                  {t('Log out')}
                </Button>
              )}
            </li>
          ))}
        </ul>
        {sessions.some((session) => !session.current) && (
          <Button variant="outline" disabled={mutation.isPending} onClick={() => mutation.mutate('others')}>
            {t('Log out everywhere else')}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
