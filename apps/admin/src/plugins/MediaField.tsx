// A picture for the forms of plugins: its address typed in, or chosen from the media library

import { useState } from 'react';
import { MediaPickerDialog } from '@/components/builder/inspector/MediaPickerDialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useCan } from '@/hooks/useCan';
import { t } from '@/i18n';

export function MediaField({ label, value, onChange }: { label: string; value: string; onChange: (url: string) => void }) {
  const [open, setOpen] = useState(false);
  const canPick = useCan('media.read');
  return (
    <div className="flex gap-2">
      <Input aria-label={label} placeholder="/uploads/image.png" value={value} onChange={(event) => onChange(event.target.value)} />
      {canPick && <Button type="button" variant="outline" onClick={() => setOpen(true)}>{t('Choose')}</Button>}
      {open && <MediaPickerDialog open onOpenChange={setOpen} onSelect={(media) => onChange(media.url)} />}
    </div>
  );
}
