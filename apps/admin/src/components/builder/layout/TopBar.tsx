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
  Redo2, 
  Eye, 
  EyeOff,
  Pencil, 
  Save,
  Grid3X3,
  Maximize2,
  ArrowLeft,
  Settings,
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
import { useBuilderStore } from '@/stores/builder';
import { useCan } from '@/hooks/useCan';
import { useBuilderContext } from '../context';
import { api } from '@/lib/api';
import { toast } from 'sonner';
import { BreakpointSelector } from '../responsive/BreakpointSelector';
import { GlobalSettingsPanel } from '../global/GlobalSettingsPanel';
import { PageSettingsPanel } from '../page/PageSettingsPanel';
import { PublishControls } from './PublishControls';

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
  const canEditTheme = useCan('theme.update');
  const { page, save, isSaving } = useBuilderContext();
  const isGlobal = page.type === 'global';
  const kindName = isGlobal ? 'Global element' : 'Page';
  const [renameDialogOpen, setRenameDialogOpen] = useState(false);
  const [newTitle, setNewTitle] = useState(pageTitle);
  const [isRenaming, setIsRenaming] = useState(false);
  const [globalSettingsOpen, setGlobalSettingsOpen] = useState(false);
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
    hasUnsavedChanges,
  } = useBuilderStore();

  const { canUndo, canRedo, actions } = useEditor((_, query) => ({
    canUndo: query.history.canUndo(),
    canRedo: query.history.canRedo(),
  }));

  // Handle rename
  const handleRename = async () => {
    if (!newTitle.trim() || newTitle.trim() === pageTitle) {
      setRenameDialogOpen(false);
      return;
    }

    try {
      setIsRenaming(true);
      if (isGlobal) await api.globalElements.rename(pageId, newTitle.trim());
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
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => navigate(isGlobal ? '/templates' : '/pages')}>
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{isGlobal ? 'Back to Templates' : 'Back to Pages'}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              onClick={openRenameDialog}
              className="flex items-center gap-2 hover:bg-muted px-2 py-1 rounded transition-colors"
            >
              <h1 className="font-semibold text-sm truncate max-w-[180px]">{pageTitle}</h1>
              {hasUnsavedChanges && (
                <span className="w-2 h-2 bg-orange-500 rounded-full" />
              )}
              <Pencil className="h-3 w-3 text-muted-foreground" />
            </button>
          </TooltipTrigger>
          <TooltipContent>Click to rename</TooltipContent>
        </Tooltip>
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
                disabled={!canUndo}
              >
                <Undo2 className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Undo (Ctrl+Z)</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                onClick={() => actions.history.redo()}
                disabled={!canRedo}
              >
                <Redo2 className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Redo (Ctrl+Y)</TooltipContent>
          </Tooltip>
        </div>

        {/* Viewport selector - Breakpoint Selector */}
        <div className="flex items-center gap-0.5 border-r pr-2 mr-2">
          <BreakpointSelector />
        </div>

        {/* Page & Global Settings */}
        <div className="flex items-center gap-0.5 border-r pr-2 mr-2">
          {!isGlobal && <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant={pageSettingsOpen ? 'secondary' : 'ghost'}
                size="icon"
                className="h-8 w-8"
                onClick={() => setPageSettingsOpen(true)}
              >
                <FileText className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Page Settings</TooltipContent>
          </Tooltip>}

          {canEditTheme && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant={globalSettingsOpen ? 'secondary' : 'ghost'}
                  size="icon"
                  className="h-8 w-8"
                  onClick={() => setGlobalSettingsOpen(true)}
                >
                  <Settings className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Global Settings</TooltipContent>
            </Tooltip>
          )}
        </div>

        {/* View options dropdown */}
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <Button 
                  variant={isWireframeMode || showSpacingVisualizer ? 'secondary' : 'ghost'} 
                  size="icon" 
                  className="h-8 w-8"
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
          </DropdownMenuContent>
        </DropdownMenu>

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
          <TooltipContent>{isPreviewMode ? 'Exit Preview' : 'Preview Page'}</TooltipContent>
        </Tooltip>

        {/* Blocks hidden on this screen size: faded in the editor, or left out */}
        {!isPreviewMode && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant={hideHiddenBlocks ? 'secondary' : 'ghost'}
                size="sm"
                className="h-8 gap-1.5"
                aria-pressed={hideHiddenBlocks}
                onClick={() => setHideHiddenBlocks(!hideHiddenBlocks)}
              >
                {hideHiddenBlocks ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                Hidden blocks
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {hideHiddenBlocks
                ? 'Blocks hidden on this screen size are left out of the editor'
                : 'Blocks hidden on this screen size are shown faded. Click to leave them out'}
            </TooltipContent>
          </Tooltip>
        )}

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
      </div>

      {/* Right section - Save status & actions */}
      <div className="flex items-center gap-3">
        {/* Save button */}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button 
              variant="outline"
              size="sm"
              className="h-8 gap-1.5"
              onClick={() => void save()} 
              disabled={isSaving || !hasUnsavedChanges}
            >
              <Save className="h-3.5 w-3.5" />
              {isSaving ? 'Saving...' : 'Save draft'}
            </Button>
          </TooltipTrigger>
          <TooltipContent>Save draft (Ctrl+S)</TooltipContent>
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

      {/* Global Settings Panel */}
      <GlobalSettingsPanel
        isOpen={globalSettingsOpen}
        onClose={() => setGlobalSettingsOpen(false)}
      />

      {/* Page Settings Panel */}
      <PageSettingsPanel
        isOpen={pageSettingsOpen}
        onClose={() => setPageSettingsOpen(false)}
        pageId={pageId}
      />
    </div>
  );
}
