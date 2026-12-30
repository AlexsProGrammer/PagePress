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
          <AlertDialogTitle>This page was changed</AlertDialogTitle>
          <AlertDialogDescription>
            {conflict?.savedBy ?? 'Someone'} saved this page
            {conflict?.savedAt ? ` ${timeAgo(conflict.savedAt)}` : ''}. The version you do not
            choose is kept in History.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <Button variant="outline" onClick={onLoadTheirs}>Load their version</Button>
          <Button onClick={onKeepMine}>Keep mine</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
