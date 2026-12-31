// PagePress v0.0.27 - 2026-12-30
// Top bar for the page builder

import { PREVIEW_VIEWERS, type PreviewViewer } from '../dynamic/canvas';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useState } from 'react';
import { useEditor } from '@craftjs/core';
import { useNavigate } from 'react-router-dom';
import { 
  Undo2, 
  Keyboard,
  Redo2, 
  Eye, 
  EyeOff,
  Pencil, 
  Grid3X3,
  Maximize2,
  ArrowLeft,
  FileText,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  DropdownMenuCheckboxItem,
} from '@/components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { shortcutLabel } from '../shortcuts';
import { useBuilderStore } from '@/stores/builder';
import { useBuilderContext } from '../context';
import { api } from '@/api';
import { toast } from 'sonner';
import { BreakpointSelector } from '../responsive/BreakpointSelector';
import { PageSettingsPanel } from '../page/PageSettingsPanel';
import { PublishControls, SaveStatusText } from './PublishControls';
import { ExampleEntrySelect } from './ExampleEntrySelect';

interface TopBarProps {
  pageId: string;
  pageTitle: string;
  onTitleChange?: (newTitle: string) => void;
}

/**
 * Top bar with save, undo/redo, viewport, and preview controls
 */
export function TopBar({ pageId, pageTitle, onTitleChange }: TopBarProps) {
  const navigate = useNavigate();
  const { page } = useBuilderContext();
  const isGlobal = page.type === 'global';
  const kindName = isGlobal ? 'Global element' : page.entry ? 'Entry' : 'Page';
  const [renameDialogOpen, setRenameDialogOpen] = useState(false);
  const [newTitle, setNewTitle] = useState(pageTitle);
  const [isRenaming, setIsRenaming] = useState(false);
  const [pageSettingsOpen, setPageSettingsOpen] = useState(false);
  
  const {
    isPreviewMode,
    setPreviewMode,
    previewViewer,
    setPreviewViewer,
    hideHiddenBlocks,
    setHideHiddenBlocks,
    isWireframeMode,
    toggleWireframeMode,
    showSpacingVisualizer,
    toggleSpacingVisualizer,
    zoom,
    setZoom,
  } = useBuilderStore();

  const { canUndo, canRedo, actions } = useEditor((_, query) => ({
    canUndo: query.history.canUndo(),
    canRedo: query.history.canRedo(),
  }));

  // Back to where the builder was opened from. A builder opened directly has no such place
  const goBack = () => {
    const state = window.history.state as { idx?: number } | null;
    if (state?.idx) navigate(-1);
    else navigate(isGlobal ? '/templates' : page.entry ? `/content/${page.type}` : '/pages');
  };

  // Handle rename
  const handleRename = async () => {
    if (!newTitle.trim() || newTitle.trim() === pageTitle) {
      setRenameDialogOpen(false);
      return;
    }

    try {
      setIsRenaming(true);
      if (isGlobal) await api.globalElements.rename(pageId, newTitle.trim());
      else if (page.entry) await api.entries.update(pageId, { title: newTitle.trim() });
      else await api.pages.update(pageId, { title: newTitle.trim() });
      onTitleChange?.(newTitle.trim());
      toast.success(`${kindName} renamed`);
      setRenameDialogOpen(false);
    } catch (error) {
      toast.error(`Failed to rename the ${kindName.toLowerCase()}`);
      console.error('Rename error:', error);
    } finally {
      setIsRenaming(false);
    }
  };

  // Open rename dialog
  const openRenameDialog = () => {
    setNewTitle(pageTitle);
    setRenameDialogOpen(true);
  };

  return (
    <div className="h-12 border-b bg-background flex items-center justify-between px-3">
      {/* Left section - Back & Title */}
      <div className="flex items-center gap-3">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={goBack} aria-label="Back">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Back</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              onClick={openRenameDialog}
              className="flex items-center gap-2 hover:bg-muted px-2 py-1 rounded transition-colors"
            >
              <h1 className="font-semibold text-sm truncate max-w-[180px]">{pageTitle}</h1>
              <Pencil className="h-3 w-3 text-muted-foreground" />
            </button>
          </TooltipTrigger>
          <TooltipContent>Click to rename</TooltipContent>
        </Tooltip>
        <SaveStatusText />
      </div>

      {/* Center section - Undo/Redo, Viewport, View Options */}
      <div className="flex items-center gap-1">
        {/* Undo/Redo */}
        <div className="flex items-center gap-0.5 border-r pr-2 mr-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                onClick={() => actions.history.undo()}
                aria-label="Undo"
                disabled={!canUndo}
              >
                <Undo2 className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Undo ({shortcutLabel('undo')})</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                onClick={() => actions.history.redo()}
                aria-label="Redo"
                disabled={!canRedo}
              >
                <Redo2 className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Redo ({shortcutLabel('redo')})</TooltipContent>
          </Tooltip>
        </div>

        {/* Viewport selector - Breakpoint Selector */}
        <div className="flex items-center gap-0.5 border-r pr-2 mr-2">
          <BreakpointSelector />
          <Select value={String(zoom)} onValueChange={(value) => setZoom(Number(value))}>
            <SelectTrigger className="h-8 w-[84px]" aria-label="Zoom">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[50, 75, 100, 125, 150].map((value) => <SelectItem key={value} value={String(value)}>{value}%</SelectItem>)}
            </SelectContent>
          </Select>
        </div>

        {/* Page settings */}
        {!isGlobal && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant={pageSettingsOpen ? 'secondary' : 'ghost'}
                size="icon"
                className="h-8 w-8"
                aria-label="Page settings"
                onClick={() => setPageSettingsOpen(true)}
              >
                <FileText className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Page Settings</TooltipContent>
          </Tooltip>
        )}

        {/* View options dropdown */}
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <Button 
                  variant={isWireframeMode || showSpacingVisualizer ? 'secondary' : 'ghost'} 
                  size="icon" 
                  className="h-8 w-8"
                  aria-label="View options"
                >
                  <Grid3X3 className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent>View Options</TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="center">
            <DropdownMenuLabel>View Options</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem
              checked={isWireframeMode}
              onCheckedChange={toggleWireframeMode}
            >
              <Grid3X3 className="h-4 w-4 mr-2" />
              Wireframe Mode
            </DropdownMenuCheckboxItem>
            <DropdownMenuCheckboxItem
              checked={showSpacingVisualizer}
              onCheckedChange={toggleSpacingVisualizer}
            >
              <Maximize2 className="h-4 w-4 mr-2" />
              Show Spacing
            </DropdownMenuCheckboxItem>
            <DropdownMenuCheckboxItem checked={hideHiddenBlocks} onCheckedChange={setHideHiddenBlocks}>
              <EyeOff className="h-4 w-4 mr-2" />
              Leave out hidden blocks
            </DropdownMenuCheckboxItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => useBuilderStore.getState().setDialog('shortcuts')}>
              <Keyboard className="h-4 w-4 mr-2" />
              Keyboard shortcuts ({shortcutLabel('help')})
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

      </div>

      <div className="flex items-center gap-3">
        {page.type === 'template' && <ExampleEntrySelect />}
        {/* Whom the preview shows the page to: its conditions are tested for this viewer */}
        {isPreviewMode && (
          <Select value={previewViewer} onValueChange={(value) => setPreviewViewer(value as PreviewViewer)}>
            <SelectTrigger className="h-8 w-[150px]" aria-label="View as">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PREVIEW_VIEWERS.map(({ value, label }) => (
                <SelectItem key={value} value={value}>
                  View as: {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {/* Preview toggle */}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant={isPreviewMode ? 'secondary' : 'ghost'}
              size="sm"
              className="h-8 gap-1.5"
              onClick={() => setPreviewMode(!isPreviewMode)}
            >
              {isPreviewMode ? (
                <>
                  <Pencil className="h-3.5 w-3.5" />
                  Edit
                </>
              ) : (
                <>
                  <Eye className="h-3.5 w-3.5" />
                  Preview
                </>
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent>{isPreviewMode ? 'Exit Preview' : 'Preview Page'} ({shortcutLabel('preview')})</TooltipContent>
        </Tooltip>

        <PublishControls />
      </div>

      {/* Rename Dialog */}
      <Dialog open={renameDialogOpen} onOpenChange={setRenameDialogOpen}>
        <DialogContent className="sm:max-w-[400px]">
          <DialogHeader>
            <DialogTitle>Rename {kindName}</DialogTitle>
            <DialogDescription>
              Enter a new name.
            </DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <Input
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Name"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  handleRename();
                }
              }}
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setRenameDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button
              onClick={handleRename}
              disabled={isRenaming || !newTitle.trim()}
            >
              {isRenaming ? 'Renaming...' : 'Rename'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Page Settings Panel */}
      <PageSettingsPanel
        isOpen={pageSettingsOpen}
        onClose={() => setPageSettingsOpen(false)}
        pageId={pageId}
      />
    </div>
  );
}
