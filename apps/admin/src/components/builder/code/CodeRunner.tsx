// Runs the code of a Code Block apart from the builder: in a sandboxed frame that the API serves
// with its own policy, so it has no access to the admin

import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { t } from '@/i18n';

export const CODE_RUNNER_URL = '/pp-admin/api/code-runner';

export interface RunnerCode {
  html: string;
  css: string;
  javascript: string;
}

interface Message { type?: string; level?: string; text?: string }

export function CodeRunner({ code, onClose }: { code: RunnerCode; onClose: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [log, setLog] = useState<Array<{ level: string; text: string }>>([]);

  useEffect(() => {
    const onMessage = (e: MessageEvent<Message>) => {
      const target = frame.current?.contentWindow;
      if (!target || e.source !== target) return;
      // The frame has no origin of its own, so "*" is the only address for it
      if (e.data.type === 'pp-runner-ready') target.postMessage({ type: 'pp-run', ...code }, '*');
      else if (e.data.type === 'pp-runner-log') setLog((lines) => [...lines.slice(-99), { level: e.data.level ?? 'log', text: e.data.text ?? '' }]);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [code]);

  return (
    <div className="flex w-2/5 min-w-0 flex-col border-l">
      <div className="flex items-center justify-between border-b px-2 py-0.5 text-xs">
        <span className="font-medium">{t('Result')}</span>
        <Button size="icon" variant="ghost" className="h-6 w-6" aria-label={t('Close result')} onClick={onClose}>
          <X className="h-3 w-3" />
        </Button>
      </div>
      <iframe ref={frame} title={t('Code result')} sandbox="allow-scripts" src={CODE_RUNNER_URL} className="min-h-0 flex-1 bg-white" />
      <ul aria-label={t('Console')} className="max-h-24 overflow-auto border-t font-mono text-[11px]">
        {log.map((line, i) => (
          <li key={i} className={line.level === 'error' ? 'px-2 text-destructive' : 'px-2'}>{line.text}</li>
        ))}
      </ul>
    </div>
  );
}
