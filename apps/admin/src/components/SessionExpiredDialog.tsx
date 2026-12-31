// PagePress v0.0.28 - 2026-12-30
// Asks for the password on top of the current page when the session ended

import { useRef, useState } from 'react';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuthStore } from '@/stores/auth';
import { t } from '@/i18n';

function LoginAgain({ inputRef }: { inputRef: React.RefObject<HTMLInputElement | null> }) {
  const username = useAuthStore((state) => state.user?.username);
  const reauthenticate = useAuthStore((state) => state.reauthenticate);
  const abandonSession = useAuthStore((state) => state.abandonSession);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);
    try {
      await reauthenticate(password);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Login failed'));
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {/* Lets password managers find the right entry */}
      <input type="hidden" autoComplete="username" value={username ?? ''} readOnly />
      <div>
        <label htmlFor="session-password" className="block text-sm font-medium mb-1">
          {t('Password for')}{' '}{username}
        </label>
        <Input
          id="session-password"
          ref={inputRef}
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          autoComplete="current-password"
        />
      </div>
      <AlertDialogFooter>
        <Button type="button" variant="outline" onClick={abandonSession}>{t('Log out')}</Button>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? t('Signing in...') : t('Sign in')}
        </Button>
      </AlertDialogFooter>
    </form>
  );
}

export function SessionExpiredDialog() {
  const open = useAuthStore((state) => state.sessionExpired);
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <AlertDialog open={open}>
      <AlertDialogContent
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          inputRef.current?.focus();
        }}
        // The builder's shortcuts must not act on the page behind
        onKeyDown={(e) => e.stopPropagation()}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{t('Your session has ended')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('Sign in again to carry on. What you were working on is still here.')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <LoginAgain inputRef={inputRef} />
      </AlertDialogContent>
    </AlertDialog>
  );
}
