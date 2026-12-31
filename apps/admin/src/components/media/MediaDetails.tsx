// PagePress v0.0.35 - 2026-12-30
// The details of one file: preview, title, alternative text, folder, focus, where it is used, replace and delete

import { useEffect, useState, type MouseEvent } from 'react';
import { api, usageFromError, type FocalPoint, type MediaFolder, type MediaItem, type MediaUsage } from '@/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AccessControl } from '@/components/members/AccessControl';
import { useMediaUsage, useRefreshMedia } from './useMediaData';
import {
  KIND_LABELS, describeUsage, dimensionsOf, formatDate, formatFileSize, kindIcon, missesAltText, thumbnailUrl,
} from './format';
import { t } from '@/i18n';

const NO_FOLDER = '__none__';

interface MediaDetailsProps {
  item: MediaItem | null;
  folders: MediaFolder[];
  canEdit: boolean;
  canUpload: boolean;
  canDelete: boolean;
  onClose: () => void;
}

export function MediaDetails({ item, folders, canEdit, canUpload, canDelete, onClose }: MediaDetailsProps) {
  const refresh = useRefreshMedia();
  const usage = useMediaUsage(item?.id ?? null);

  const [title, setTitle] = useState('');
  const [altText, setAltText] = useState('');
  const [folderId, setFolderId] = useState(NO_FOLDER);
  const [focus, setFocus] = useState<FocalPoint | null>(null);
  const [saving, setSaving] = useState(false);
  const [replacing, setReplacing] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [blockedBy, setBlockedBy] = useState<MediaUsage[]>([]);

  // A different file starts from its saved values. A refresh of the same file keeps what is typed
  const itemId = item?.id ?? null;
  useEffect(() => {
    if (!item) return;
    setTitle(item.title ?? '');
    setAltText(item.altText ?? '');
    setFolderId(item.folderId ?? NO_FOLDER);
    setFocus(item.focalPoint);
    setError(null);
    setConfirmDelete(false);
    setBlockedBy([]);
    // Only the file changes the start values, not its refreshed copies
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemId]);

  if (!item) return null;

  const dirty = title !== (item.title ?? '')
    || altText !== (item.altText ?? '')
    || (folderId === NO_FOLDER ? null : folderId) !== item.folderId
    || JSON.stringify(focus) !== JSON.stringify(item.focalPoint);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await api.media.update(item.id, {
        title: title.trim() || null,
        altText: altText.trim() || null,
        folderId: folderId === NO_FOLDER ? null : folderId,
        focalPoint: focus,
      });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('The changes could not be saved'));
    } finally {
      setSaving(false);
    }
  };

  /** A click on the preview sets the point that stays in view when the image is cropped */
  const setFocusFromClick = (event: MouseEvent<HTMLDivElement>) => {
    if (!canEdit || item.kind !== 'image') return;
    const box = event.currentTarget.getBoundingClientRect();
    const x = Math.round(((event.clientX - box.left) / box.width) * 100);
    const y = Math.round(((event.clientY - box.top) / box.height) * 100);
    setFocus({ x: Math.min(100, Math.max(0, x)), y: Math.min(100, Math.max(0, y)) });
  };

  const replace = async (file: File) => {
    setError(null);
    setReplacing(0);
    try {
      await api.media.replace(item.id, file, (fraction) => setReplacing(fraction));
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('The file could not be replaced'));
    } finally {
      setReplacing(null);
    }
  };

  const remove = async (force: boolean) => {
    setError(null);
    try {
      await api.media.delete(item.id, force);
      await refresh();
      onClose();
    } catch (err) {
      const places = usageFromError(err);
      if (places.length > 0) {
        setBlockedBy(places);
        setConfirmDelete(true);
      } else {
        setError(err instanceof Error ? err.message : t('The file could not be deleted'));
      }
    }
  };

  const places = usage.data ?? [];
  const url = `${window.location.origin}${item.url}`;

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-[760px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="truncate">{item.originalName}</DialogTitle>
          <DialogDescription>
            {KIND_LABELS[item.kind ?? 'document']} · {formatFileSize(item.size)}
            {dimensionsOf(item) && ` · ${dimensionsOf(item)}`}{' '}{t('· Uploaded')}{' '}{formatDate(item.createdAt)}
          </DialogDescription>
        </DialogHeader>

        {/* Preview. On an image, a click sets the focus */}
        <div className="space-y-2">
          <div
            className="relative aspect-video bg-muted rounded-lg overflow-hidden flex items-center justify-center"
            onClick={setFocusFromClick}
            role={canEdit && item.kind === 'image' ? 'button' : undefined}
            aria-label={canEdit && item.kind === 'image' ? t('Click to set the focus of the image') : undefined}
          >
            {item.kind === 'image' ? (
              <img src={thumbnailUrl(item)} alt={item.altText || item.originalName} className="max-w-full max-h-full object-contain" />
            ) : (
              <span className="text-6xl">{kindIcon(item.kind)}</span>
            )}
            {item.kind === 'image' && focus && (
              <span
                className="absolute w-4 h-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-primary/80 shadow"
                style={{ left: `${focus.x}%`, top: `${focus.y}%` }}
              />
            )}
          </div>
          {item.kind === 'image' && canEdit && (
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>{focus ? t('Focus: {{x}}% from the left, {{y}}% from the top', { x: focus.x, y: focus.y }) : t('Focus: centre (click the image to change it)')}</span>
              {focus && <Button variant="ghost" size="sm" onClick={() => setFocus(null)}>{t('Reset focus')}</Button>}
            </div>
          )}
        </div>

        {/* Editable fields */}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="media-title">{t('Title')}</Label>
            <Input id="media-title" value={title} maxLength={200} disabled={!canEdit} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="media-folder">{t('Folder')}</Label>
            <Select value={folderId} onValueChange={setFolderId} disabled={!canEdit}>
              <SelectTrigger id="media-folder" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_FOLDER}>{t('No folder')}</SelectItem>
                {folders.map((folder) => (
                  <SelectItem key={folder.id} value={folder.id}>{folder.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {item.kind === 'image' && (
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="media-alt">{t('Alternative text')}</Label>
              <Input
                id="media-alt"
                value={altText}
                maxLength={500}
                disabled={!canEdit}
                placeholder={t('Describe the image for people who cannot see it')}
                onChange={(e) => setAltText(e.target.value)}
              />
              {missesAltText(item) && !altText && (
                <p className="text-xs text-amber-700 dark:text-amber-400">{t('This image has no alternative text yet')}</p>
              )}
            </div>
          )}
        </div>

        <AccessControl
          key={item.id}
          value={item.access ?? null} disabled={!canEdit}
          save={async (access, force) => {
            await api.access.media(item.id, access, force);
            await refresh();
          }}
        />

        {/* Address */}
        <div className="space-y-1.5">
          <Label htmlFor="media-url">{t('Address')}</Label>
          <div className="flex gap-2">
            <Input id="media-url" value={item.url} readOnly className="font-mono text-sm" />
            <Button variant="outline" onClick={() => navigator.clipboard.writeText(url)}>{t('Copy')}</Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {t('The address stays the same when the file is replaced. {{mimeType}}', { mimeType: item.mimeType })}
            {item.variants.length > 0 && t(' · {{count}} smaller versions for the site', { count: item.variants.length })}
          </p>
        </div>

        {/* Where it is used */}
        <div className="space-y-1.5">
          <Label>{t('Used in')}</Label>
          {usage.isLoading ? (
            <p className="text-sm text-muted-foreground">{t('Checking…')}</p>
          ) : places.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('Nothing uses this file yet')}</p>
          ) : (
            <ul className="text-sm list-disc pl-5 space-y-0.5">
              {places.map((place) => (
                <li key={`${place.type}-${place.id ?? place.name}`}>{describeUsage(place)}</li>
              ))}
            </ul>
          )}
        </div>

        {error && <p className="text-sm text-destructive">{error}</p>}

        {confirmDelete && (
          <div className="rounded-md border border-destructive p-3 text-sm space-y-2">
            <p className="font-medium text-destructive">{t('This file is still used. Deleting it breaks these places:')}</p>
            <ul className="list-disc pl-5">
              {blockedBy.map((place) => (
                <li key={`${place.type}-${place.id ?? place.name}`}>{describeUsage(place)}</li>
              ))}
            </ul>
          </div>
        )}

        <DialogFooter className="flex-wrap gap-2 sm:justify-between">
          <div className="flex flex-wrap gap-2">
            {canUpload && (
              <label className="inline-flex">
                <input
                  type="file"
                  className="hidden"
                  accept={item.mimeType}
                  disabled={replacing !== null}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) void replace(file);
                  }}
                />
                <span className="inline-flex items-center justify-center rounded-md border px-4 py-2 text-sm cursor-pointer hover:bg-accent">
                  {replacing !== null ? t('Replacing… {{value}}%', { value: Math.round(replacing * 100) }) : t('Replace file')}
                </span>
              </label>
            )}
            {canDelete && !confirmDelete && (
              <Button variant="destructive" onClick={() => void remove(false)}>{t('Delete')}</Button>
            )}
            {canDelete && confirmDelete && (
              <Button variant="destructive" onClick={() => void remove(true)}>{t('Delete anyway')}</Button>
            )}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>{t('Close')}</Button>
            {canEdit && (
              <Button onClick={() => void save()} disabled={!dirty || saving}>
                {saving ? t('Saving…') : t('Save')}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
