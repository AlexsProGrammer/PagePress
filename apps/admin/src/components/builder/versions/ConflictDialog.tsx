// PagePress v0.0.26 - 2026-12-30
// Somebody else saved the page first: the user decides which version stays

import type { DraftConflict } from '@pagepress/types';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { timeAgo } from './format';
import { t } from '@/i18n';

interface ConflictDialogProps {
  conflict: DraftConflict | null;
  onKeepMine: () => void;
  onLoadTheirs: () => void;
}

export function ConflictDialog({ conflict, onKeepMine, onLoadTheirs }: ConflictDialogProps) {
  return (
    <AlertDialog open={conflict !== null}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('This page was changed')}</AlertDialogTitle>
          <AlertDialogDescription>
            {conflict?.savedBy ?? t('Someone')}{' '}{t('saved this page')}
            {conflict?.savedAt ? ` ${timeAgo(conflict.savedAt)}` : ''}{t('. The version you do not choose is kept in History.')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <Button variant="outline" onClick={onLoadTheirs}>{t('Load their version')}</Button>
          <Button onClick={onKeepMine}>{t('Keep mine')}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
