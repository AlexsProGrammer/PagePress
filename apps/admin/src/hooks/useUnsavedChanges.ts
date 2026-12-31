// PagePress v0.0.43 - 2026-12-31
// Warns before a form with changes is left, by a link, "Back" or closing the tab

import { useEffect } from 'react';
import { useBeforeUnload, useBlocker } from 'react-router-dom';
import { t } from '@/i18n';

export const UNSAVED_MESSAGE = t('You have unsaved changes. Leave and lose them?');

export function useUnsavedChanges(dirty: boolean): void {
  useBeforeUnload((event) => {
    if (dirty) event.preventDefault();
  });
  // Changing filters or tabs on the same page leaves nothing behind
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (window.confirm(UNSAVED_MESSAGE)) blocker.proceed();
    else blocker.reset();
  }, [blocker]);
}
