// PagePress v0.0.29 - 2026-12-30
// A settings field for an image: typed in, or chosen from the media library

import { useState } from 'react';
import type { ControllerRenderProps } from 'react-hook-form';
import type { SiteSettings } from '@pagepress/types';
import { useCan } from '@/hooks/useCan';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FormControl, FormDescription, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { MediaPickerDialog } from '@/components/builder/inspector/MediaPickerDialog';
import { t } from '@/i18n';

/** Uploads are stored without the domain, so they survive a change of domain */
function toUploadsPath(url: string): string {
  const { pathname } = new URL(url, window.location.origin);
  return pathname.startsWith('/uploads/') ? pathname : url;
}

interface ImageSettingFieldProps {
  label: string;
  description: string;
  field: ControllerRenderProps<SiteSettings, 'logoUrl' | 'faviconUrl' | 'socialImageUrl'>;
}

export function ImageSettingField({ label, description, field }: ImageSettingFieldProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const canPick = useCan('media.read');

  return (
    <FormItem>
      <FormLabel>{label}</FormLabel>
      <div className="flex gap-2">
        <FormControl>
          <Input placeholder="/uploads/image.png" {...field} />
        </FormControl>
        {canPick && (
          <Button type="button" variant="outline" onClick={() => setPickerOpen(true)}>
            {t('Choose')}
          </Button>
        )}
        {field.value && (
          <Button type="button" variant="ghost" onClick={() => field.onChange('')}>
            {t('Remove')}
          </Button>
        )}
      </div>
      {field.value && (
        <img src={field.value} alt={`${label} preview`} className="max-h-16 max-w-48 rounded border object-contain" />
      )}
      <FormDescription>{description}</FormDescription>
      <FormMessage />
      <MediaPickerDialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        onSelect={(media) => field.onChange(toUploadsPath(media.url))}
      />
    </FormItem>
  );
}
