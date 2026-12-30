// PagePress v0.0.27 - 2026-12-30
// Changes from an earlier visit that never reached the server

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import type { LocalCopy } from '@/lib/localCopy';

interface RestoreCopyDialogProps {
  copy: LocalCopy | null;
  onRestore: () => void;
  onDiscard: () => void;
}

/** "14:32", with the date if it was not today */
function formatEditedAt(editedAt: number): string {
  const date = new Date(editedAt);
  const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return date.toDateString() === new Date().toDateString() ? time : `${date.toLocaleDateString()}, ${time}`;
}

export function RestoreCopyDialog({ copy, onRestore, onDiscard }: RestoreCopyDialogProps) {
  return (
    <AlertDialog open={copy !== null}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Restore unsaved changes?</AlertDialogTitle>
          <AlertDialogDescription>
            Unsaved changes from {copy && formatEditedAt(copy.editedAt)} were found. Restore?
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onDiscard}>Discard</AlertDialogCancel>
          <AlertDialogAction onClick={onRestore}>Restore</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
