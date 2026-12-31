// PagePress v0.0.22 - 2026-12-30
// Confirms deleting a user and asks who takes over their content

import { useEffect, useState } from 'react';
import { api, type User, type UserContent } from '@/api';
import { useAuthStore } from '@/stores/auth';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { t } from '@/i18n';

const LABELS: Record<keyof UserContent, [string, string]> = {
  pages: ['page', 'pages'],
  media: ['file', 'files'],
  sectionTemplates: ['section template', 'section templates'],
  globalElements: ['global element', 'global elements'],
  invites: ['invite', 'invites'],
};

/** "12 pages and 40 files", or an empty string if the user owns nothing */
function describeContent(content: UserContent): string {
  const parts = (Object.keys(LABELS) as (keyof UserContent)[])
    .filter((key) => content[key] > 0)
    .map((key) => `${content[key]} ${LABELS[key][content[key] === 1 ? 0 : 1]}`);
  return new Intl.ListFormat('en', { type: 'conjunction' }).format(parts);
}

/** Every user, so that any of them can be chosen */
async function listAllUsers(): Promise<User[]> {
  const first = await api.users.list({ page: 1, limit: 100 });
  const rest = await Promise.all(
    Array.from({ length: Math.max(first.pagination.totalPages - 1, 0) }, (_, i) =>
      api.users.list({ page: i + 2, limit: 100 })),
  );
  return [first, ...rest].flatMap((result) => result.users);
}

interface DeleteUserDialogProps {
  user: User;
  onClose: () => void;
  onDeleted: () => void;
}

export function DeleteUserDialog({ user, onClose, onDeleted }: DeleteUserDialogProps) {
  const currentUserId = useAuthStore((state) => state.user?.id);
  const [content, setContent] = useState<UserContent | null>(null);
  const [candidates, setCandidates] = useState<User[]>([]);
  const [heirId, setHeirId] = useState(currentUserId ?? '');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    Promise.all([api.users.get(user.id), listAllUsers()])
      .then(([details, all]) => {
        setContent(details.content);
        setCandidates(all.filter((u) => u.id !== user.id));
      })
      .catch(() => toast.error(t('Failed to load what this user owns')));
  }, [user.id]);

  const handleDelete = async () => {
    setSubmitting(true);
    try {
      await api.users.delete(user.id, heirId);
      toast.success(t('User deleted'));
      onDeleted();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('Failed to delete user'));
    } finally {
      setSubmitting(false);
    }
  };

  const owned = content ? describeContent(content) : '';

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('Delete User')}</DialogTitle>
          <DialogDescription>
            {t('Are you sure you want to delete')}{' '}<strong>{user.username}</strong>{t('? This action cannot be undone.')}
          </DialogDescription>
        </DialogHeader>
        {!content ? (
          <p className="text-sm text-muted-foreground">{t('Checking what {{username}} owns...', { username: user.username })}</p>
        ) : owned ? (
          <div className="space-y-2">
            <p className="text-sm">{t('{{username}} owns {{owned}}. Hand them over to:', { username: user.username, owned })}</p>
            <Select value={heirId} onValueChange={setHeirId}>
              <SelectTrigger aria-label={t('New owner')}><SelectValue /></SelectTrigger>
              <SelectContent>
                {candidates.map((u) => (
                  <SelectItem key={u.id} value={u.id}>
                    {u.id === currentUserId ? t('{{username}} (you)', { username: u.username }) : u.username}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{t('{{username}} owns no content.', { username: user.username })}</p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{t('Cancel')}</Button>
          <Button variant="destructive" onClick={handleDelete} disabled={submitting || !content}>
            {submitting ? t('Deleting...') : t('Delete User')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
