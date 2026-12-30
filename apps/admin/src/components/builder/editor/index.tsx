// PagePress v0.0.38 - 2026-12-30
// Editor Components Barrel Export. The rich text editor (TipTap) and the code editor (Monaco) are loaded
// when they are first shown, not with the builder (plan 19)

import { lazy, Suspense } from 'react';
import type { RichTextEditorProps } from './RichTextEditor';
import type { CodeEditorProps } from './CodeEditor';
import { CodeEditor as CodeEditorImpl } from './CodeEditor';

export type { RichTextEditorProps } from './RichTextEditor';
export type { CodeEditorProps } from './CodeEditor';

const RichTextEditorImpl = lazy(() =>
  import('./RichTextEditor').then((module) => ({ default: module.RichTextEditor })),
);

/** Shown while the editor loads. Its height keeps the layout from jumping when it arrives */
function EditorLoading() {
  return <div aria-busy="true" className="min-h-[2.5rem] w-full rounded-md border bg-muted/30" />;
}

export function RichTextEditor(props: RichTextEditorProps) {
  return (
    <Suspense fallback={<EditorLoading />}>
      <RichTextEditorImpl {...props} />
    </Suspense>
  );
}

export function CodeEditor(props: CodeEditorProps) {
  return <CodeEditorImpl {...props} />;
}
