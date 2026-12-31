// Pasting from the system clipboard onto the canvas: elements, pictures, picture addresses and text

import { useEffect } from 'react';
import { useEditor, type NodeTree } from '@craftjs/core';
import { toast } from 'sonner';
import { api } from '@/api';
import { useCan } from '@/hooks/useCan';
import { useBuilderStore } from '@/stores/builder';
import { insertTargetFor } from '../blocks/insert';
import { CLIPBOARD_KEY, hasClipboard, isSystemClipboardStale } from '../utils/clipboard';
import type { SerializedTree } from '../utils/nodeTree';
import { isTyping } from '../utils/isTyping';
import {
  containsCode, elementsFromText, imageElement, isImageAddress, mediaAddresses, textElements,
} from '../utils/pasteContent';
import { t } from '@/i18n';

async function reportMissing(addresses: string[]) {
  const checks = await Promise.all(addresses.map(async (address) => {
    try {
      return (await fetch(address, { method: 'HEAD' })).ok ? null : address;
    } catch {
      return address;
    }
  }));
  const missing = checks.filter((address): address is string => address !== null);
  if (missing.length === 0) return;
  toast.warning(t('{{count}} {{value}} missing on this site', { count: missing.length, value: missing.length === 1 ? t('image or file is') : t('images or files are') }), {
    description: missing.join(', '),
    duration: 15_000,
  });
}

export function useSystemPaste(pasteElements: (tree?: SerializedTree) => boolean | void) {
  const { query, actions } = useEditor();
  const canWriteCode = useCan('code.write');
  const canUpload = useCan('media.create');

  useEffect(() => {
    /** Adds the elements one after the other, as one undo step */
    const add = (trees: NodeTree[]) => {
      const where = insertTargetFor(query, query.getEvent('selected').first() as string | undefined);
      let added = 0;
      for (const tree of trees) {
        if (!query.node(where.parentId).isDroppable(tree.nodes[tree.rootNodeId]!)) {
          toast.error(t('This cannot be pasted here'));
          break;
        }
        (added ? actions.history.merge() : actions).addNodeTree(tree, where.parentId, where.index + added);
        added++;
      }
      if (added) {
        actions.selectNode(trees[added - 1]!.rootNodeId);
        toast.success(t('Pasted'));
      }
    };

    const handle = async (text: string, files: File[]) => {
      const picture = files.find((file) => file.type.startsWith('image/'));
      if (picture) {
        if (!canUpload) {
          toast.error(t('You do not have the permission to upload pictures'));
          return;
        }
        const { media } = await api.media.upload(picture);
        add([imageElement(query, media.url, media.altText ?? '')]);
        return;
      }
      // What was copied in this builder last
      if (!text.trim() || text === localStorage.getItem(CLIPBOARD_KEY) || (isSystemClipboardStale() && hasClipboard())) {
        pasteElements();
        return;
      }
      const tree = elementsFromText(text);
      if (tree) {
        if (!canWriteCode && containsCode(tree.nodes)) {
          toast.error(t('These elements contain custom code, which you do not have the permission to add'));
          return;
        }
        if (pasteElements(tree)) await reportMissing(mediaAddresses(tree.nodes));
        return;
      }
      if (isImageAddress(text)) add([imageElement(query, text.trim(), '')]);
      else add(textElements(query, text));
    };

    const onPaste = (e: ClipboardEvent) => {
      if (isTyping(e.target) || useBuilderStore.getState().isPreviewMode) return;
      e.preventDefault();
      // Read now: the data is gone once the event has passed
      const text = e.clipboardData?.getData('text/plain') ?? '';
      const files = Array.from(e.clipboardData?.files ?? []);
      void handle(text, files).catch((error: unknown) => {
        console.error('Paste error:', error);
        toast.error(t('Failed to paste'), { description: error instanceof Error ? error.message : undefined });
      });
    };

    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [query, actions, canWriteCode, canUpload, pasteElements]);
}
