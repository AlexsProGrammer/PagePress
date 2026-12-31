// The code editor of the builder (Monaco): Code Blocks, element CSS, page code and class CSS.
// With formatting, search and replace, and full screen

import { lazy, Suspense, useRef, useState } from 'react';
import type { editor } from 'monaco-editor';
import type { Monaco } from '@monaco-editor/react';
import { Loader2, Maximize2, Minimize2, Search, WandSparkles } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { canFormat, errorPosition, formatCode } from '../code/format';
import { t } from '@/i18n';

// Lazy load Monaco to reduce initial bundle size. The editor and its workers come from our own files (lib/monaco)
const MonacoEditorComponent = lazy(() =>
  import('@/lib/monaco')
    .then(() => import('@monaco-editor/react'))
    .then((mod) => ({ default: mod.default }))
);

const MARKER_OWNER = 'prettier';

export interface CodeEditorProps {
  /** Code content */
  value: string;
  /** Called when content changes */
  onChange: (value: string) => void;
  /** Programming language (html, css, javascript) */
  language?: string;
  /** Editor height. "100%" fills the parent, toolbar included */
  height?: string | number;
  readOnly?: boolean;
  className?: string;
  /** Shown in the toolbar and read by screen readers */
  label?: string;
}

function Loading({ height }: { height: string | number }) {
  return (
    <div className="flex items-center justify-center bg-muted" style={{ height }}>
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </div>
  );
}

export function CodeEditor({
  value,
  onChange,
  language = 'html',
  height = 300,
  readOnly = false,
  className,
  label = t('Code'),
}: CodeEditorProps) {
  const editorRef = useRef<{ editor: editor.IStandaloneCodeEditor; monaco: Monaco } | null>(null);
  const [fullScreen, setFullScreen] = useState(false);
  const fill = fullScreen || height === '100%';

  const format = async () => {
    if (!canFormat(language)) return;
    const mounted = editorRef.current;
    const model = mounted?.editor.getModel();
    if (model) mounted!.monaco.editor.setModelMarkers(model, MARKER_OWNER, []);
    try {
      const formatted = await formatCode(value, language);
      if (formatted !== value) onChange(formatted);
    } catch (error) {
      const at = errorPosition(error);
      const message = error instanceof Error ? error.message.split('\n')[0]! : t('The code cannot be read');
      if (model && at) {
        mounted!.monaco.editor.setModelMarkers(model, MARKER_OWNER, [{
          severity: mounted!.monaco.MarkerSeverity.Error,
          message,
          startLineNumber: at.line,
          startColumn: at.column,
          endLineNumber: at.line,
          endColumn: at.column + 1,
        }]);
      }
      toast.error(t('The code has an error and was not formatted'), { description: message });
    }
  };

  const tool = 'flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-muted disabled:opacity-50';

  return (
    <div
      // The builder's shortcuts do not act in here
      data-code-panel
      className={cn(
        'flex flex-col overflow-hidden border bg-background',
        fullScreen ? 'fixed inset-0 z-[60]' : 'relative rounded-md',
        height === '100%' && !fullScreen && 'h-full',
        className
      )}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div role="toolbar" aria-label={`${label} tools`} className="flex items-center gap-1 border-b px-1 py-0.5 text-xs">
        <span className="mr-auto truncate px-1 text-muted-foreground">{label}</span>
        <button type="button" className={tool} disabled={readOnly || !canFormat(language)} onClick={() => void format()}>
          <WandSparkles className="h-3 w-3" aria-hidden="true" />
          {t('Format')}
        </button>
        <button
          type="button"
          className={tool}
          onClick={() => {
            editorRef.current?.editor.focus();
            void editorRef.current?.editor.getAction('editor.action.startFindReplaceAction')?.run();
          }}
        >
          <Search className="h-3 w-3" aria-hidden="true" />
          {t('Find and replace')}
        </button>
        <button type="button" className={tool} aria-pressed={fullScreen} onClick={() => setFullScreen(!fullScreen)}>
          {fullScreen ? <Minimize2 className="h-3 w-3" aria-hidden="true" /> : <Maximize2 className="h-3 w-3" aria-hidden="true" />}
          {fullScreen ? t('Exit full screen') : t('Full screen')}
        </button>
      </div>
      <div className={cn(fill && 'min-h-0 flex-1')} style={fill ? undefined : { height }}>
        <Suspense fallback={<Loading height="100%" />}>
          <MonacoEditorComponent
            height="100%"
            language={language}
            value={value}
            theme="vs-dark"
            onChange={(next: string | undefined) => { if (next !== undefined) onChange(next); }}
            onMount={(mounted: editor.IStandaloneCodeEditor, monaco: Monaco) => { editorRef.current = { editor: mounted, monaco }; }}
            options={{
              readOnly,
              ariaLabel: label,
              minimap: { enabled: false },
              wordWrap: 'on',
              tabSize: 2,
              fontSize: 13,
              automaticLayout: true,
              scrollBeyondLastLine: false,
              fixedOverflowWidgets: true,
              padding: { top: 8, bottom: 8 },
            }}
            loading={<Loading height="100%" />}
          />
        </Suspense>
      </div>
    </div>
  );
}

export default CodeEditor;
