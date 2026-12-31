import { Button } from '@/components/ui/button';
import { t } from '@/i18n';

/** Stays at the bottom of a form as long as there is something to save */
export function SaveBar({ dirty, saving, label = t('Save'), onDiscard }: {
  dirty: boolean;
  saving: boolean;
  label?: string;
  onDiscard?: () => void;
}) {
  if (!dirty) return null;
  return (
    <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-3 border-t bg-background py-3">
      <p className="mr-auto text-sm text-muted-foreground">{t('You have unsaved changes')}</p>
      {onDiscard && <Button type="button" variant="outline" onClick={onDiscard} disabled={saving}>{t('Discard')}</Button>}
      <Button type="submit" loading={saving}>{saving ? t('Saving...') : label}</Button>
    </div>
  );
}
