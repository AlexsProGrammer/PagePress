import { Button } from '@/components/ui/button';

/** Stays at the bottom of a form as long as there is something to save */
export function SaveBar({ dirty, saving, label = 'Save', onDiscard }: {
  dirty: boolean;
  saving: boolean;
  label?: string;
  onDiscard?: () => void;
}) {
  if (!dirty) return null;
  return (
    <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-3 border-t bg-background py-3">
      <p className="mr-auto text-sm text-muted-foreground">You have unsaved changes</p>
      {onDiscard && <Button type="button" variant="outline" onClick={onDiscard} disabled={saving}>Discard</Button>}
      <Button type="submit" disabled={saving}>{saving ? 'Saving...' : label}</Button>
    </div>
  );
}
