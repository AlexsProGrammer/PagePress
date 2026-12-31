// The "?" overview of all keyboard shortcuts, and the command menu (Ctrl+K). Both are made from
// the list in shortcuts.ts

import { useEditor } from '@craftjs/core';
import { Command } from 'cmdk';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useNavigate } from 'react-router-dom';
import { runCommand } from '@/plugins/commands';
import { mayUse, usePluginStore } from '@/plugins/store';
import { useAuthStore } from '@/stores/auth';
import { useBuilderStore } from '@/stores/builder';
import { BLOCKS } from '../blocks/catalog';
import { useInsertBlock, revealNode } from '../blocks/insert';
import { useBuilderContext } from '../context';
import { formatCombo, SHORTCUTS, shortcutLabel, type ShortcutGroup } from '../shortcuts';
import { t } from '@/i18n';

const GROUPS: ShortcutGroup[] = ['Clipboard', 'History', 'Selection', 'Edit', 'View'];

function ShortcutList() {
  return (
    <div className="grid max-h-[60vh] gap-4 overflow-auto sm:grid-cols-2">
      {GROUPS.map((group) => (
        <section key={group} aria-label={t(group)}>
          <h3 className="mb-1 text-xs font-semibold uppercase text-muted-foreground">{t(group)}</h3>
          <dl>
            {SHORTCUTS.filter((shortcut) => shortcut.group === group).map((shortcut) => (
              <div key={shortcut.id} className="flex items-center justify-between gap-2 py-0.5 text-sm">
                <dt>{t(shortcut.label)}</dt>
                <dd className="flex gap-1">
                  {shortcut.keys.map((combo) => (
                    <kbd key={formatCombo(combo)} className="rounded border bg-muted px-1.5 font-mono text-xs">{formatCombo(combo)}</kbd>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}

const ITEM = 'flex cursor-pointer items-center justify-between gap-2 rounded px-2 py-1.5 text-sm data-[selected=true]:bg-muted';
const HEADING = '[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-muted-foreground';

/** Shortcuts that make no sense in a menu */
const NOT_LISTED = new Set(['commands', 'escape', 'editText', 'previous', 'next', 'parent', 'child']);

function Commands({ close }: { close: () => void }) {
  const { run } = useBuilderContext();
  const insert = useInsertBlock();
  const navigate = useNavigate();
  const permissions = useAuthStore((state) => state.user?.permissions);
  const commands = usePluginStore((state) => state.commands).filter(mayUse(permissions));
  const { nodes, actions, query } = useEditor((state) => ({ nodes: state.nodes }));
  /** Closed first, so that the focus is back on the canvas */
  const choose = (action: () => void) => () => {
    close();
    setTimeout(action, 0);
  };

  return (
    <Command loop>
      <Command.Input aria-label={t('Search commands')} placeholder={t('Search commands, blocks and elements...')} autoFocus className="w-full rounded border bg-background px-3 py-2 text-sm" />
      <Command.List className="mt-2 max-h-[50vh] overflow-auto">
        <Command.Empty className="py-4 text-center text-sm text-muted-foreground">{t('Nothing found')}</Command.Empty>
        <Command.Group heading={t('Commands')} className={HEADING}>
          {SHORTCUTS.filter((shortcut) => !NOT_LISTED.has(shortcut.id)).map((shortcut) => (
            <Command.Item key={shortcut.id} value={t(shortcut.label)} className={ITEM} onSelect={choose(() => run(shortcut.id))}>
              <span>{t(shortcut.label)}</span>
              <kbd className="font-mono text-xs text-muted-foreground">{shortcutLabel(shortcut.id)}</kbd>
            </Command.Item>
          ))}
        </Command.Group>
        {commands.length > 0 && (
          <Command.Group heading={t('Plugins')} className={HEADING}>
            {commands.map((command) => (
              <Command.Item key={`${command.pluginId}/${command.id}`} value={`${command.label} ${command.pluginName}`} className={ITEM}
                onSelect={choose(() => runCommand(command, (path) => void navigate(path)))}>
                {command.label}
              </Command.Item>
            ))}
          </Command.Group>
        )}
        <Command.Group heading={t('Add')} className={HEADING}>
          {BLOCKS.map((block) => (
            <Command.Item key={block.id} value={t('Add {{label}}', { label: block.label })} className={ITEM} onSelect={choose(() => insert(block))}>
              {t('Add {{label}}', { label: block.label })}
            </Command.Item>
          ))}
        </Command.Group>
        <Command.Group heading={t('Elements on this page')} className={HEADING}>
          {Object.entries(nodes).filter(([id]) => id !== 'ROOT').map(([id, node]) => {
            const metadata = node.data.props.metadata as { customName?: string } | undefined;
            const name = metadata?.customName || t(node.data.displayName);
            const text = typeof node.data.props.text === 'string' ? node.data.props.text.slice(0, 40) : '';
            return (
              <Command.Item key={id} value={`${name} ${text} ${id}`} className={ITEM}
                onSelect={choose(() => { actions.selectNode(id); revealNode(query, id); })}>
                <span>{name}</span>
                <span className="truncate text-xs text-muted-foreground">{text}</span>
              </Command.Item>
            );
          })}
        </Command.Group>
      </Command.List>
    </Command>
  );
}

export function ShortcutDialogs() {
  const dialog = useBuilderStore((s) => s.dialog);
  const setDialog = useBuilderStore((s) => s.setDialog);
  const close = () => setDialog(null);

  return (
    <Dialog open={dialog !== null} onOpenChange={(open) => { if (!open) close(); }}>
      {dialog !== null && (
        <DialogContent className="sm:max-w-[640px]">
          <DialogHeader>
            <DialogTitle>{dialog === 'commands' ? t('Commands') : t('Keyboard shortcuts')}</DialogTitle>
            <DialogDescription>
              {dialog === 'commands' ? t('Run a command, add a block or find an element.') : t('They do not act while you type in a field or in the code editor.')}
            </DialogDescription>
          </DialogHeader>
          {dialog === 'commands' ? <Commands close={close} /> : <ShortcutList />}
        </DialogContent>
      )}
    </Dialog>
  );
}
