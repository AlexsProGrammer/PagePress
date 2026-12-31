// PagePress v0.0.10 - 2025-12-04
// Custom code page settings tab

import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Separator } from '@/components/ui/separator';
import { AlertTriangle } from 'lucide-react';
import type { PageSettings } from '../../global/types';
import { CodeEditor } from '../../editor';
import { CodeLockedNotice } from '../../editor/CodeLockedNotice';
import { useCan } from '@/hooks/useCan';
import { t } from '@/i18n';

interface CustomCodeTabProps {
  settings: PageSettings;
  onUpdate: (updates: Partial<PageSettings>) => void;
}

/**
 * Custom Code tab - CSS and JavaScript injection for this page
 */
export function CustomCodeTab({ settings, onUpdate }: CustomCodeTabProps) {
  const canWriteCode = useCan('code.write');

  return (
    <div className="space-y-6">
      {!canWriteCode && <CodeLockedNotice />}

      <div className="flex items-start gap-2 p-3 bg-yellow-500/10 border border-yellow-500/20 rounded-lg">
        <AlertTriangle className="h-4 w-4 text-yellow-600 shrink-0 mt-0.5" />
        <p className="text-xs text-yellow-700 dark:text-yellow-400">
          {t('Custom code is injected directly into the page. Use with caution and ensure your code is properly tested.')}
        </p>
      </div>

      <div>
        <h3 className="text-sm font-medium mb-4">{t('Custom CSS')}</h3>
        <div className="space-y-2">
          <Label>{t('Page Styles')}</Label>
<CodeEditor
              label={t('Page Styles')}
              value={settings.customCss || ''}
              onChange={(value) => onUpdate({ customCss: value })}
              language="css"
              height={180}
              readOnly={!canWriteCode}
            />
          <p className="text-xs text-muted-foreground">
            {t('CSS that will be injected into this page only. Do not include')}{' '}
            <code className="bg-muted px-1 rounded">&lt;style&gt;</code>{' '}{t('tags.')}
          </p>
        </div>
      </div>

      <Separator />

      <div>
        <h3 className="text-sm font-medium mb-4">{t('Custom JavaScript')}</h3>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>{t('Head Scripts')}</Label>
            <CodeEditor
              label={t('Head Scripts')}
              value={settings.jsHead || ''}
              onChange={(value) => onUpdate({ jsHead: value })}
              language="javascript"
              height={150}
              readOnly={!canWriteCode}
            />
            <p className="text-xs text-muted-foreground">
              {t('JavaScript injected into the')}{' '}
              <code className="bg-muted px-1 rounded">&lt;head&gt;</code>{t('. Runs before page content loads.')}
            </p>
          </div>

          <div className="space-y-2">
            <Label>{t('Body Scripts')}</Label>
            <CodeEditor
              label={t('Body Scripts')}
              value={settings.jsBody || ''}
              onChange={(value) => onUpdate({ jsBody: value })}
              language="javascript"
              height={180}
              readOnly={!canWriteCode}
            />
            <p className="text-xs text-muted-foreground">
              {t('JavaScript injected at the end of')}{' '}
              <code className="bg-muted px-1 rounded">&lt;body&gt;</code>{t('. Runs after page content loads.')}
            </p>
          </div>
        </div>
      </div>

      <Separator />

      <div>
        <h3 className="text-sm font-medium mb-4">{t('External Resources')}</h3>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="external-css">{t('External Stylesheets')}</Label>
            <Textarea
              id="external-css"
              value={settings.externalCss || ''}
              onChange={(e) => onUpdate({ externalCss: e.target.value })}
              placeholder={`https://fonts.googleapis.com/css2?family=Inter\nhttps://cdn.example.com/styles.css`}
              rows={3}
              className="font-mono text-xs"
              readOnly={!canWriteCode}
            />
            <p className="text-xs text-muted-foreground">
              {t('One URL per line. External CSS files to load on this page.')}
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="external-js">{t('External Scripts')}</Label>
            <Textarea
              id="external-js"
              value={settings.externalJs || ''}
              onChange={(e) => onUpdate({ externalJs: e.target.value })}
              placeholder={`https://cdn.example.com/library.js\nhttps://analytics.example.com/script.js`}
              rows={3}
              className="font-mono text-xs"
              readOnly={!canWriteCode}
            />
            <p className="text-xs text-muted-foreground">
              {t('One URL per line. External JS files to load on this page.')}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
