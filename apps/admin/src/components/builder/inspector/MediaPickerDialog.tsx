// PagePress v0.0.35 - 2026-12-30
// Media picker of the builder and the settings: the media library in a dialog, where one file is chosen

import { useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import type { MediaItem } from '@/api';
import { MediaLibrary, type LibraryAccept } from '@/components/media/MediaLibrary';
import { t } from '@/i18n';

interface MediaPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (media: MediaItem) => void;
  accept?: LibraryAccept;
}

const DESCRIPTIONS: Record<LibraryAccept, string> = {
  image: t('Choose an image from the media library, or upload a new one'),
  video: t('Choose a video from the media library, or upload a new one'),
  all: t('Choose a file from the media library, or upload a new one'),
};

/**
 * Media picker dialog component
 */
export function MediaPickerDialog({
  open,
  onOpenChange,
  onSelect,
  accept = 'image',
}: MediaPickerDialogProps) {
  const [chosen, setChosen] = useState<MediaItem | null>(null);

  // A new opening starts without a choice
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) setChosen(null);
  }

  const confirm = () => {
    if (!chosen) return;
    onSelect(chosen);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>{t('Select Media')}</DialogTitle>
          <DialogDescription>{DESCRIPTIONS[accept]}</DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-auto min-h-[300px]">
          <MediaLibrary mode="pick" accept={accept} chosen={chosen} onChoose={setChosen} />
        </div>

        <DialogFooter className="border-t pt-4">
          <p className="mr-auto self-center text-sm text-muted-foreground">
            {chosen ? chosen.title || chosen.originalName : t('Nothing chosen')}
          </p>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('Cancel')}
          </Button>
          <Button onClick={confirm} disabled={!chosen}>
            {t('Select')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
