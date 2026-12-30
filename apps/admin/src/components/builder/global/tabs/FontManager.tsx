// PagePress v0.0.31 - 2026-12-30
// Fonts stored on this server: fetched once from Google Fonts, or uploaded

import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { GOOGLE_FONTS } from '@pagepress/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { api, type ThemeSettingsResponse } from '@/lib/api';
import { useGlobalSettingsStore } from '../globalSettingsStore';

const WEIGHTS = [300, 400, 500, 600, 700, 800];

export function FontManager() {
  const fonts = useGlobalSettingsStore((state) => state.themeSettings?.fonts) ?? [];
  const setThemeSettings = useGlobalSettingsStore((state) => state.setThemeSettings);
  const [family, setFamily] = useState('');
  const [weights, setWeights] = useState([400, 700]);
  const [upload, setUpload] = useState({ family: '', weight: '400', style: 'normal' });
  const [busy, setBusy] = useState(false);

  const run = async (request: () => Promise<ThemeSettingsResponse>, done: string) => {
    setBusy(true);
    try {
      setThemeSettings((await request()).settings);
      toast.success(done);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'The font could not be saved');
    } finally {
      setBusy(false);
    }
  };

  const toggle = (weight: number) =>
    setWeights((current) => (current.includes(weight) ? current.filter((w) => w !== weight) : [...current, weight]));

  return (
    <div className="space-y-3 rounded-lg border p-3">
      <Label className="text-xs font-medium">Your fonts</Label>
      {fonts.length === 0 && <p className="text-xs text-muted-foreground">No fonts added yet.</p>}
      {fonts.map((font) => (
        <div key={font.id} className="flex items-center justify-between text-sm">
          <span className="truncate">
            {font.family} <span className="text-xs text-muted-foreground">({font.source})</span>
          </span>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 w-7 p-0"
            aria-label={`Remove ${font.family}`}
            disabled={busy}
            onClick={() => run(() => api.theme.removeFont(font.id), `${font.family} removed`)}
          >
            <Trash2 className="h-3 w-3" />
          </Button>
        </div>
      ))}

      <div className="space-y-2 border-t pt-3">
        <Label className="text-xs">Add from Google Fonts</Label>
        <Select value={family} onValueChange={setFamily}>
          <SelectTrigger className="h-8" aria-label="Google font">
            <SelectValue placeholder="Choose a font" />
          </SelectTrigger>
          <SelectContent>
            {GOOGLE_FONTS.filter((name) => !fonts.some((f) => f.family === name)).map((name) => (
              <SelectItem key={name} value={name}>{name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Weights">
          {WEIGHTS.map((weight) => (
            <Button
              key={weight}
              variant={weights.includes(weight) ? 'secondary' : 'outline'}
              size="sm"
              className="h-6 px-2 text-xs"
              aria-pressed={weights.includes(weight)}
              onClick={() => toggle(weight)}
            >
              {weight}
            </Button>
          ))}
        </div>
        <Button
          size="sm"
          className="w-full h-8"
          disabled={busy || !family || weights.length === 0}
          onClick={() => run(() => api.theme.installFont(family, weights), `${family} added`)}
        >
          Download to this server
        </Button>
        <p className="text-[10px] text-muted-foreground">
          The server downloads the files once. Visitors never contact Google.
        </p>
      </div>

      <div className="space-y-2 border-t pt-3">
        <Label className="text-xs">Upload a WOFF2 file</Label>
        <Input
          className="h-8 text-xs"
          placeholder="Font name"
          aria-label="Font name"
          value={upload.family}
          onChange={(e) => setUpload({ ...upload, family: e.target.value })}
        />
        <div className="flex gap-2">
          <Select value={upload.weight} onValueChange={(weight) => setUpload({ ...upload, weight })}>
            <SelectTrigger className="h-8" aria-label="Weight of the file">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {WEIGHTS.map((weight) => (
                <SelectItem key={weight} value={String(weight)}>{weight}</SelectItem>
              ))}
              <SelectItem value="100 900">Variable</SelectItem>
            </SelectContent>
          </Select>
          <Select value={upload.style} onValueChange={(style) => setUpload({ ...upload, style })}>
            <SelectTrigger className="h-8" aria-label="Style of the file">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="normal">Normal</SelectItem>
              <SelectItem value="italic">Italic</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Input
          type="file"
          accept=".woff2,font/woff2"
          aria-label="WOFF2 file"
          className="h-8 text-xs"
          disabled={busy || !upload.family.trim()}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) {
              void run(
                () => api.theme.uploadFont(file, upload.family.trim(), upload.weight, upload.style),
                `${upload.family.trim()} added`,
              );
            }
          }}
        />
      </div>
    </div>
  );
}
