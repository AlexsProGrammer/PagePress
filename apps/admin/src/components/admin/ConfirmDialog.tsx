import { useState, type ReactNode } from 'react';
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { t } from '@/i18n';

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  /** For what cannot be undone: the user has to type this text first */
  typedConfirmation?: string;
  busy?: boolean;
  onConfirm: () => void;
}

export function ConfirmDialog({ open, onOpenChange, ...props }: ConfirmDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      {/* The content is mounted anew each time, so the typed text starts empty */}
      <AlertDialogContent>
        <ConfirmForm {...props} />
      </AlertDialogContent>
    </AlertDialog>
  );
}

function ConfirmForm({
  title, description, confirmLabel, typedConfirmation, busy, onConfirm,
}: Omit<ConfirmDialogProps, 'open' | 'onOpenChange'>) {
  const [typed, setTyped] = useState('');
  const confirmed = !typedConfirmation || typed === typedConfirmation;

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (confirmed && !busy) onConfirm();
      }}
    >
      <AlertDialogHeader>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        <AlertDialogDescription>{description}</AlertDialogDescription>
      </AlertDialogHeader>
      {typedConfirmation && (
        <label className="block space-y-1 text-sm">
          <span>{t('Type')}{' '}<strong>{typedConfirmation}</strong>{' '}{t('to confirm')}</span>
          <Input value={typed} onChange={(event) => setTyped(event.target.value)} autoComplete="off" />
        </label>
      )}
      <AlertDialogFooter>
        <AlertDialogCancel type="button">{t('Cancel')}</AlertDialogCancel>
        <Button type="submit" variant="destructive" disabled={!confirmed} loading={busy}>{confirmLabel}</Button>
      </AlertDialogFooter>
    </form>
  );
}
