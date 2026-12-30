// PagePress v0.0.26 - 2026-12-30
// Visual page builder with Craft.js

import { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate, useBlocker } from 'react-router-dom';
import { Editor, useEditor, type SerializedNodes } from '@craftjs/core';
import { TooltipProvider } from '@/components/ui/tooltip';
import { usePageBuilder } from '@/hooks/usePageBuilder';
import type { Page } from '@/lib/api';
import { useBuilderStore } from '@/stores/builder';
import { useGlobalSettingsStore } from '@/components/builder/global/globalSettingsStore';
import { componentResolver } from '@/components/builder/resolver';
import { maskUnknownBlocks, serializeEditor } from '@/components/builder/utils/missingBlocks';
import { TopBar, LeftSidebar, RightSidebar, Canvas } from '@/components/builder/layout';
import { BuilderProvider, useBuilderContext } from '@/components/builder/context';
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

/**
 * Builder page component
 */
export function BuilderPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  
  const { page, isLoading, error, actions: pageActions } = usePageBuilder(id || '');

  const { reset, setHasUnsavedChanges, isPreviewMode, hasUnsavedChanges } = useBuilderStore();

  // Local state for page title (can be updated via rename)
  // IMPORTANT: Must be before any conditional returns to follow Rules of Hooks
  const [currentTitle, setCurrentTitle] = useState(page?.title || '');

  // Navigation blocker for unsaved changes
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      hasUnsavedChanges && currentLocation.pathname !== nextLocation.pathname
  );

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

  // Warn before browser close with unsaved changes
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedChanges) {
        e.preventDefault();
        e.returnValue = '';
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedChanges]);

  // Handle keyboard shortcuts are now in BuilderProvider

  // Loading state
  if (isLoading) {
    return (
      <div className="h-screen flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto mb-4" />
          <p className="text-muted-foreground">Loading page...</p>
        </div>
      </div>
    );
  }

  // Error state
  if (error) {
    return (
      <div className="h-screen flex items-center justify-center">
        <div className="text-center">
          <p className="text-destructive mb-4">Failed to load page</p>
          <p className="text-muted-foreground mb-4">{error.message}</p>
          <button
            onClick={() => navigate('/pages')}
            className="text-primary hover:underline"
          >
            Back to Pages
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
          <p className="text-muted-foreground mb-4">Page not found</p>
          <button
            onClick={() => navigate('/pages')}
            className="text-primary hover:underline"
          >
            Back to Pages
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
        onNodesChange={(query) => {
          // Compared with the saved content, so that undoing back to it counts as saved
          const { savedContent } = useBuilderStore.getState();
          if (savedContent !== null) {
            setHasUnsavedChanges(JSON.stringify(serializeEditor(query)) !== savedContent);
          }
        }}
      >
        <BuilderProvider page={page} pageActions={pageActions}>
          <BuilderLayout
            page={page}
            pageTitle={currentTitle}
            onTitleChange={setCurrentTitle}
          />
        </BuilderProvider>
      </Editor>

      {/* Unsaved changes dialog */}
      <AlertDialog open={blocker.state === 'blocked'}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Unsaved Changes</AlertDialogTitle>
            <AlertDialogDescription>
              You have unsaved changes. Are you sure you want to leave? Your changes will be lost.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => blocker.reset?.()}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction onClick={() => blocker.proceed?.()}>
              Leave Anyway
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

  return (
    <div className="h-screen flex flex-col bg-background">
      <AutoSaveHandler />
      <TopBar
        pageId={page.id}
        pageTitle={pageTitle}
        onTitleChange={onTitleChange}
      />
      <div className="flex-1 flex overflow-hidden">
        <LeftSidebar />
        <Canvas initialContent={initialContent} />
        <RightSidebar />
      </div>
    </div>
  );
}

/**
 * Saves the draft a while after something changed
 */
function AutoSaveHandler() {
  const { save, hasConflict } = useBuilderContext();
  const { autoSaveEnabled, autoSaveInterval, hasUnsavedChanges, saveStatus } = useBuilderStore();
  const saveRef = useRef(save);

  useEffect(() => {
    saveRef.current = save;
  }, [save]);

  useEffect(() => {
    if (!autoSaveEnabled || !hasUnsavedChanges || hasConflict || saveStatus === 'saving') {
      return;
    }

    const timer = setTimeout(() => {
      void saveRef.current({ silent: true });
    }, autoSaveInterval);

    return () => clearTimeout(timer);
  }, [autoSaveEnabled, autoSaveInterval, hasUnsavedChanges, hasConflict, saveStatus]);

  return null;
}
