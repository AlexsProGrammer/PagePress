// PagePress v0.0.27 - 2026-12-30
// Visual page builder with Craft.js

import { useDocumentTitle } from '@/app/useDocumentTitle';
import { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate, useBlocker } from 'react-router-dom';
import { DefaultEventHandlers, Editor, useEditor, type SerializedNodes } from '@craftjs/core';
import { TooltipProvider } from '@/components/ui/tooltip';
import { usePageBuilder } from '@/hooks/usePageBuilder';
import { useAutosave } from '@/hooks/useAutosave';
import type { DocumentKind, Page } from '@/api';
import { useBuilderStore } from '@/stores/builder';
import { useBreakpointStore } from '@/components/builder/responsive/breakpointStore';
import { useGlobalSettingsStore } from '@/components/builder/global/globalSettingsStore';
import { componentResolver } from '@/components/builder/resolver';
import { useDynamicDataStore } from '@/components/builder/dynamic/dynamicDataStore';
import { maskUnknownBlocks } from '@/components/builder/utils/missingBlocks';
import { TopBar, LeftPanels, RightSidebar, Canvas } from '@/components/builder/layout';
import { SmallScreen } from '@/components/builder/layout/SmallScreen';
import { ShortcutDialogs } from '@/components/builder/layout/ShortcutDialogs';
import '@/components/builder/utils/coalesceHistory';
import { CodePanel } from '@/components/builder/code/CodePanel';
import { QuickInsert } from '@/components/builder/blocks/QuickInsert';
import { BuilderProvider } from '@/components/builder/context';
import { StyleClassesSync } from '@/components/builder/classes/StyleClassesSync';
import { markContentSaved } from '@/components/builder/utils/editorContent';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { t } from '@/i18n';

/**
 * Builder page component
 */
export function BuilderPage({ kind = 'page' }: { kind?: DocumentKind }) {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  
  const { page, isLoading, error, actions: pageActions } = usePageBuilder(id || '', kind);

  const { reset, isPreviewMode } = useBuilderStore();
  const autosave = useAutosave();

  // Local state for page title (can be updated via rename)
  // IMPORTANT: Must be before any conditional returns to follow Rules of Hooks
  const [currentTitle, setCurrentTitle] = useState(page?.title || '');
  useDocumentTitle(currentTitle || t('Builder'));

  // The canvas shows the page's own title, slug and homepage flag, and fresh site values on every open
  const setDynamicPage = useDynamicDataStore((s) => s.setPage);
  const clearDynamicData = useDynamicDataStore((s) => s.clear);
  useEffect(() => {
    clearDynamicData();
    return () => setDynamicPage(null);
  }, [clearDynamicData, setDynamicPage]);
  useEffect(() => {
    if (!page) return;
    setDynamicPage({ id: page.id, title: currentTitle, slug: page.slug, isHomepage: page.isHomepage });
  }, [page, currentTitle, setDynamicPage]);
  // An entry is its own example; a template's is chosen in the top bar
  const setExample = useDynamicDataStore((s) => s.setExample);
  const ownEntry = page?.entry ? page.id : null;
  useEffect(() => {
    if (ownEntry) void setExample(ownEntry);
  }, [ownEntry, setExample]);

  // Leaving saves first; the dialog only appears if that fails
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      autosave.isDirty() && currentLocation.pathname !== nextLocation.pathname
  );
  const [leaveBlocked, setLeaveBlocked] = useState(false);
  const blockerRef = useRef(blocker);
  useEffect(() => {
    blockerRef.current = blocker;
  });

  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    void autosave.flush().then((saved) => {
      if (saved) blockerRef.current.proceed?.();
      else setLeaveBlocked(true);
    });
  }, [blocker.state, autosave]);

  // Reset builder state on mount
  useEffect(() => {
    reset();
    return () => {
      reset();
    };
  }, [reset]);

  // Redirect if no page ID
  useEffect(() => {
    if (!id) {
      navigate('/pages');
    }
  }, [id, navigate]);

  // Update title if page changes
  const [syncedTitle, setSyncedTitle] = useState(page?.title);
  if (syncedTitle !== page?.title) {
    setSyncedTitle(page?.title);
    if (page?.title) {
      setCurrentTitle(page.title);
    }
  }

  // Save when the tab is hidden, the connection returns or the window closes
  useEffect(() => {
    const flush = () => void autosave.flush();
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!autosave.isDirty()) return;
      flush();
      e.preventDefault();
      e.returnValue = '';
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', flush);
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('online', flush);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [autosave]);

  // Handle keyboard shortcuts are now in BuilderProvider

  // Loading state
  if (isLoading) {
    return (
      <div className="h-screen flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto mb-4" />
          <p className="text-muted-foreground">{t('Loading page...')}</p>
        </div>
      </div>
    );
  }

  // Error state
  if (error) {
    return (
      <div className="h-screen flex items-center justify-center">
        <div className="text-center">
          <p className="text-destructive mb-4">{t('Failed to load page')}</p>
          <p className="text-muted-foreground mb-4">{error.message}</p>
          <button
            onClick={() => navigate('/pages')}
            className="text-primary hover:underline"
          >
            {t('Back to Pages')}
          </button>
        </div>
      </div>
    );
  }

  // No page found
  if (!page) {
    return (
      <div className="h-screen flex items-center justify-center">
        <div className="text-center">
          <p className="text-muted-foreground mb-4">{t('Page not found')}</p>
          <button
            onClick={() => navigate('/pages')}
            className="text-primary hover:underline"
          >
            {t('Back to Pages')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <TooltipProvider>
      <Editor
        key={page.id}
        resolver={componentResolver}
        enabled={!isPreviewMode}
        // Shift, Ctrl or Cmd adds to the selection
        handlers={(store) => new DefaultEventHandlers({
          store,
          removeHoverOnMouseleave: false,
          isMultiSelectEnabled: (e: MouseEvent) => e.shiftKey || e.ctrlKey || e.metaKey,
        })}
        onNodesChange={() => {
          // Changes while content is loading are not the user's
          if (useBuilderStore.getState().savedContent !== null) autosave.change();
        }}
      >
        <BuilderProvider page={page} pageActions={pageActions} autosave={autosave}>
          <StyleClassesSync />
          <BuilderLayout
            page={page}
            pageTitle={currentTitle}
            onTitleChange={setCurrentTitle}
          />
        </BuilderProvider>
      </Editor>

      {/* Unsaved changes dialog */}
      <AlertDialog open={blocker.state === 'blocked' && leaveBlocked}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('Unsaved Changes')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('Your latest changes could not be saved. If you leave, they are only kept in this browser, and you can restore them when you open the page here again.')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => { setLeaveBlocked(false); blocker.reset?.(); }}>
              {t('Cancel')}
            </AlertDialogCancel>
            <AlertDialogAction onClick={() => { setLeaveBlocked(false); blocker.proceed?.(); }}>
              {t('Leave Anyway')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </TooltipProvider>
  );
}

/**
 * Internal builder layout that has access to Editor context
 */
interface BuilderLayoutProps {
  page: Page;
  pageTitle: string;
  onTitleChange: (newTitle: string) => void;
}

function BuilderLayout({ page, pageTitle, onTitleChange }: BuilderLayoutProps) {
  const isPreviewMode = useBuilderStore((s) => s.isPreviewMode);
  const { loadThemeSettings } = useGlobalSettingsStore();
  const { actions, query } = useEditor();

  // What the editor starts with: the draft, or else what is published. Later
  // changes of the page must not replace what the user is working on
  const [initialContent] = useState(() => {
    const content = page.draftJson ?? page.contentJson;
    // Only use it if it is a valid Craft.js state (has a ROOT key)
    return content && 'ROOT' in content
      ? JSON.stringify(maskUnknownBlocks(content as unknown as SerializedNodes, componentResolver))
      : undefined;
  });

  // Once the content is on the canvas, it counts as saved. Undo must not reach
  // back into what the blocks adjusted while loading.
  // Only once: Craft.js hands out new `actions` and `query` objects on re-renders
  const editorRef = useRef({ actions, query });
  useEffect(() => {
    const timer = setTimeout(() => {
      editorRef.current.actions.history.clear();
      markContentSaved(editorRef.current.query);
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  // Load global theme settings on mount
  useEffect(() => {
    loadThemeSettings();
  }, [loadThemeSettings]);

  // The builder always starts with desktop
  useEffect(() => {
    useBreakpointStore.getState().setBreakpoint('desktop');
  }, []);

  return (
    <>
    <SmallScreen page={page} />
    <div className="h-screen flex flex-col bg-background max-lg:hidden">
      <TopBar
        pageId={page.id}
        pageTitle={pageTitle}
        onTitleChange={onTitleChange}
      />
      {page.type === 'global' && (
        <p className="border-b bg-purple-50 px-3 py-1.5 text-center text-xs text-purple-900">
          {t('You are editing a global element. Publishing changes it on every page that uses it.')}
        </p>
      )}
      <div className="flex-1 flex overflow-hidden">
        <LeftPanels />
        <Canvas initialContent={initialContent} />
        <RightSidebar />
      </div>
      {!isPreviewMode && <CodePanel />}
    </div>
    <QuickInsert />
    <ShortcutDialogs />
    </>
  );
}
