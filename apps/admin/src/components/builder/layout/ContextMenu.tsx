// PagePress v0.0.15 - 2026-02-28
// Right-click context menu for builder elements

import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { GLOBAL_ELEMENT_TYPE } from '@pagepress/types';
import { useEditor } from '@craftjs/core';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useBuilderStore } from '@/stores/builder';
import { toast } from 'sonner';
import { useCan } from '@/hooks/useCan';
import { collectTree } from '../utils/nodeTree';
import { useGlobalElementActions } from '../globals/globalElementActions';
import { useBuilderContext } from '../context';
import { shortcutLabel } from '../shortcuts';
import { useClipboard } from '../hooks/useClipboard';
import { api, type SectionTemplateCategory } from '@/api';
import { t } from '@/i18n';

interface BuilderContextMenuProps {
  children: React.ReactNode;
}

/**
 * BuilderContextMenu - Provides right-click context menu for canvas elements
 */
export function BuilderContextMenu({ children }: BuilderContextMenuProps) {
  const { isPreviewMode, editingNodeId } = useBuilderStore();
  const { copy, cut, paste, canPaste } = useClipboard();
  const canCreateTemplates = useCan('templates.create');
  const canReadTemplates = useCan('templates.read');
  const canUpdateTemplates = useCan('templates.read', 'templates.update');
  const { page, save, deleteSelected, duplicateSelected, wrapSelected, run } = useBuilderContext();
  const { makeGlobal, detach } = useGlobalElementActions();
  const navigate = useNavigate();
  const [saveAsTemplateOpen, setSaveAsTemplateOpen] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [templateCategory, setTemplateCategory] = useState<SectionTemplateCategory>('other');
  const [templateDescription, setTemplateDescription] = useState('');
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [nodeToSave, setNodeToSave] = useState<string | null>(null);

  const {
    selected,
    parentId,
    siblings,
    actions,
    query,
    elementId,
  } = useEditor((state) => {
    const [selectedId] = state.events.selected;
    const node = selectedId ? state.nodes[selectedId] : null;
    const pId = node?.data.parent;
    const parent = pId ? state.nodes[pId] : null;
    const sibs = parent?.data.nodes || [];

    return {
      selected: selectedId,
      parentId: pId,
      siblings: sibs,
      elementId: node?.data.name === GLOBAL_ELEMENT_TYPE ? (node.data.props.globalElementId as string) : null,
    };
  });

  const currentIndex = siblings.indexOf(selected || '');
  const canMoveUp = currentIndex > 0;
  const canMoveDown = currentIndex < siblings.length - 1;
  const isRoot = selected === 'ROOT';

  // Action handlers
  const handleMoveUp = useCallback(() => {
    if (!selected || !canMoveUp || !parentId) return;
    actions.move(selected, parentId, currentIndex - 1);
  }, [selected, canMoveUp, parentId, currentIndex, actions]);

  const handleMoveDown = useCallback(() => {
    if (!selected || !canMoveDown || !parentId) return;
    actions.move(selected, parentId, currentIndex + 2);
  }, [selected, canMoveDown, parentId, currentIndex, actions]);

  const handleMoveToTop = useCallback(() => {
    if (!selected || !parentId || currentIndex === 0) return;
    actions.move(selected, parentId, 0);
  }, [selected, parentId, currentIndex, actions]);

  const handleMoveToBottom = useCallback(() => {
    if (!selected || !parentId || currentIndex === siblings.length - 1) return;
    actions.move(selected, parentId, siblings.length);
  }, [selected, parentId, currentIndex, siblings.length, actions]);

  const handleSelectParent = useCallback(() => {
    if (parentId && parentId !== 'ROOT') {
      actions.selectNode(parentId);
    }
  }, [parentId, actions]);

  const handleSaveAsTemplate = useCallback(() => {
    if (!selected || isRoot) return;
    setNodeToSave(selected);
    const node = query.node(selected).get();
    setTemplateName(node.data.custom?.displayName || node.data.displayName || node.data.name || t('My Template'));
    setTemplateCategory('other');
    setTemplateDescription('');
    setSaveAsTemplateOpen(true);
  }, [selected, isRoot, query]);

  const handleConfirmSaveAsTemplate = useCallback(async () => {
    if (!nodeToSave || !templateName.trim()) return;
    try {
      setSavingTemplate(true);
      await api.sectionTemplates.create({
        name: templateName.trim(),
        description: templateDescription.trim() || undefined,
        category: templateCategory,
        contentJson: collectTree(query, nodeToSave) as unknown as Record<string, unknown>,
      });
      toast.success(t('Saved as section template'));
      setSaveAsTemplateOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('Failed to save template'));
    } finally {
      setSavingTemplate(false);
    }
  }, [nodeToSave, templateName, templateDescription, templateCategory, query]);

  const handleMakeGlobal = useCallback(async () => {
    if (!selected || isRoot) return;
    const node = query.node(selected).get();
    const name = node.data.custom?.displayName || node.data.displayName || node.data.name || t('Global Element');
    // So that the server knows what code the page already has
    if (!(await save({ silent: true }))) return;
    await makeGlobal(selected, name, page.type === 'global' ? undefined : page.id);
  }, [selected, isRoot, query, save, makeGlobal, page.type, page.id]);

  // In preview mode, just render children
  if (isPreviewMode) {
    return <>{children}</>;
  }

  // If editing text, we might want to allow browser default behavior for text interaction
  // But we still wrap it to maintain structure
  if (editingNodeId) {
    // Check if the click target is inside the editing node
    // This logic is handled by the trigger's onContextMenu
  }

  return (
    <>
    <ContextMenu>
      <ContextMenuTrigger asChild className="context-menu-trigger">
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent className="w-56">
        {selected && !isRoot ? (
          <>
            {/* Edit Actions */}
            <ContextMenuItem onClick={copy}>
              {t('Copy')}
              <ContextMenuShortcut>{shortcutLabel('copy')}</ContextMenuShortcut>
            </ContextMenuItem>
            <ContextMenuItem onClick={cut}>
              {t('Cut')}
              <ContextMenuShortcut>{shortcutLabel('cut')}</ContextMenuShortcut>
            </ContextMenuItem>
            <ContextMenuItem onClick={() => paste()} disabled={!canPaste}>
              {t('Paste')}
              <ContextMenuShortcut>{shortcutLabel('paste')}</ContextMenuShortcut>
            </ContextMenuItem>
            <ContextMenuItem onClick={duplicateSelected}>
              {t('Duplicate')}
              <ContextMenuShortcut>{shortcutLabel('duplicate')}</ContextMenuShortcut>
            </ContextMenuItem>

            <ContextMenuItem onClick={wrapSelected}>
              {t('Wrap in a container')}
              <ContextMenuShortcut>{shortcutLabel('wrap')}</ContextMenuShortcut>
            </ContextMenuItem>
            <ContextMenuItem onClick={() => run('copyStyle')}>
              {t('Copy style')}
              <ContextMenuShortcut>{shortcutLabel('copyStyle')}</ContextMenuShortcut>
            </ContextMenuItem>
            <ContextMenuItem onClick={() => run('pasteStyle')}>
              {t('Paste style')}
              <ContextMenuShortcut>{shortcutLabel('pasteStyle')}</ContextMenuShortcut>
            </ContextMenuItem>

            <ContextMenuSeparator />

            {/* Move Actions */}
            <ContextMenuSub>
              <ContextMenuSubTrigger>{t('Move')}</ContextMenuSubTrigger>
              <ContextMenuSubContent>
                <ContextMenuItem onClick={handleMoveUp} disabled={!canMoveUp}>
                  {t('Move Up')}
                  <ContextMenuShortcut>{shortcutLabel('moveUp')}</ContextMenuShortcut>
                </ContextMenuItem>
                <ContextMenuItem onClick={handleMoveDown} disabled={!canMoveDown}>
                  {t('Move Down')}
                  <ContextMenuShortcut>{shortcutLabel('moveDown')}</ContextMenuShortcut>
                </ContextMenuItem>
                <ContextMenuSeparator />
                <ContextMenuItem onClick={handleMoveToTop} disabled={currentIndex === 0}>
                  {t('Move to Top')}
                </ContextMenuItem>
                <ContextMenuItem onClick={handleMoveToBottom} disabled={currentIndex === siblings.length - 1}>
                  {t('Move to Bottom')}
                </ContextMenuItem>
              </ContextMenuSubContent>
            </ContextMenuSub>

            {/* Selection */}
            {parentId && parentId !== 'ROOT' && (
              <ContextMenuItem onClick={handleSelectParent}>
                {t('Select Parent')}
              </ContextMenuItem>
            )}

            <ContextMenuSeparator />

            {canCreateTemplates && (
              <ContextMenuItem onClick={handleSaveAsTemplate}>
                {t('Save as Template')}
              </ContextMenuItem>
            )}

            {/* Global Element */}
            {elementId ? canReadTemplates && (
              <>
                {canUpdateTemplates && (
                  <ContextMenuItem onClick={() => navigate(`/global-elements/${elementId}/edit`)}>
                    {t('Edit Global Element')}
                  </ContextMenuItem>
                )}
                <ContextMenuItem onClick={() => void detach(selected)}>
                  {t('Detach Global Element')}
                </ContextMenuItem>
              </>
            ) : canCreateTemplates && (
              <ContextMenuItem onClick={() => void handleMakeGlobal()}>
                {t('Make Global')}
              </ContextMenuItem>
            )}

            <ContextMenuSeparator />

            {/* Delete */}
            <ContextMenuItem
              onClick={deleteSelected}
              className="text-destructive focus:text-destructive"
            >
              {t('Delete')}
              <ContextMenuShortcut>{shortcutLabel('delete')}</ContextMenuShortcut>
            </ContextMenuItem>
          </>
        ) : (
          <>
            <ContextMenuItem onClick={() => paste()} disabled={!canPaste}>
              {t('Paste')}
              <ContextMenuShortcut>{shortcutLabel('paste')}</ContextMenuShortcut>
            </ContextMenuItem>
            <ContextMenuItem disabled>
              <span className="text-muted-foreground">{t('No element selected')}</span>
            </ContextMenuItem>
          </>
        )}
      </ContextMenuContent>
    </ContextMenu>

      {/* Save as Template Dialog */}
      <Dialog open={saveAsTemplateOpen} onOpenChange={setSaveAsTemplateOpen}>
        <DialogContent className="sm:max-w-[400px]">
          <DialogHeader>
            <DialogTitle>{t('Save as Template')}</DialogTitle>
            <DialogDescription>{t('Save this element as a reusable section template.')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="template-name">{t('Name')}</Label>
              <Input
                id="template-name"
                value={templateName}
                onChange={(e) => setTemplateName(e.target.value)}
                placeholder={t('Template name')}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="template-category">{t('Category')}</Label>
              <select
                id="template-category"
                className="w-full h-9 border rounded-md px-3 text-sm bg-background"
                value={templateCategory}
                onChange={(e) => setTemplateCategory(e.target.value as SectionTemplateCategory)}
              >
                <option value="hero">{t('Hero')}</option>
                <option value="features">{t('Features')}</option>
                <option value="cta">{t('Call to Action')}</option>
                <option value="contact">{t('Contact')}</option>
                <option value="testimonials">{t('Testimonials')}</option>
                <option value="pricing">{t('Pricing')}</option>
                <option value="faq">{t('FAQ')}</option>
                <option value="footer">{t('Footer')}</option>
                <option value="header">{t('Header')}</option>
                <option value="content">{t('Content')}</option>
                <option value="gallery">{t('Gallery')}</option>
                <option value="other">{t('Other')}</option>
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="template-desc">{t('Description (optional)')}</Label>
              <Input
                id="template-desc"
                value={templateDescription}
                onChange={(e) => setTemplateDescription(e.target.value)}
                placeholder={t('Brief description')}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSaveAsTemplateOpen(false)}>{t('Cancel')}</Button>
            <Button onClick={handleConfirmSaveAsTemplate} disabled={savingTemplate || !templateName.trim()}>
              {savingTemplate ? t('Saving...') : t('Save Template')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
