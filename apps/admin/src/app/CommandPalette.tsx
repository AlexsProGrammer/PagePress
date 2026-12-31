// Ctrl+K: go to a page, find content, start an action

import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Command } from 'cmdk';
import {
  ExternalLink, FileText, Globe, Image, Newspaper, LayoutTemplate, Puzzle, Settings, SunMoon, User as UserIcon, type LucideIcon,
} from 'lucide-react';
import type { SearchResultKind } from '@pagepress/types';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { api } from '@/api';
import { useAuthStore } from '@/stores/auth';
import { useDebounced } from '@/hooks/useDebounced';
import { NEW_ACTIONS } from './actions';
import { resultPath } from './resultPath';
import { allowedBy, visibleNavigation } from './navigation';
import { usePluginNavigation } from '@/plugins/navigation';
import { mayUse, usePluginStore } from '@/plugins/store';
import { runCommand } from '@/plugins/commands';
import { useContentNavigation } from './contentNavigation';
import { THEMES, useThemeStore } from './theme';
import { t } from '@/i18n';

const SETTINGS_TABS = [
  ['general', t('General')], ['branding', t('Branding')], ['seo', 'SEO'], ['media', t('Media')], ['social', t('Social')], ['code', t('Code')],
] as const;

const KINDS: Record<SearchResultKind, { label: string; icon: LucideIcon }> = {
  page: { label: t('Page'), icon: FileText },
  template: { label: t('Template'), icon: LayoutTemplate },
  sectionTemplate: { label: t('Section template'), icon: LayoutTemplate },
  globalElement: { label: t('Global element'), icon: Globe },
  media: { label: t('Media'), icon: Image },
  user: { label: t('User'), icon: UserIcon },
  entry: { label: t('Entry'), icon: Newspaper },
};

interface Item {
  id: string;
  label: string;
  detail?: string;
  icon: LucideIcon;
  run: () => void;
}

export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  // After going somewhere the focus belongs to the heading of that page, not to where it was before
  const left = useRef(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="top-[10%] translate-y-0 gap-0 overflow-hidden p-0 data-[state=closed]:slide-out-to-top-0 data-[state=open]:slide-in-from-top-0"
        onCloseAutoFocus={(event) => {
          if (left.current) event.preventDefault();
          left.current = false;
        }}
      >
        <DialogTitle className="sr-only">{t('Search')}</DialogTitle>
        <DialogDescription className="sr-only">{t('Type to find pages and actions, then press Enter')}</DialogDescription>
        <Palette close={(leaving) => { left.current = leaving; onOpenChange(false); }} />
      </DialogContent>
    </Dialog>
  );
}

/** Mounted only while open, so every search starts empty */
function Palette({ close }: { close: (leaving: boolean) => void }) {
  const navigate = useNavigate();
  const permissions = useAuthStore((state) => state.user?.permissions);
  const superAdmin = useAuthStore((state) => state.user?.role === 'super_admin');
  const more = [...usePluginNavigation(), ...useContentNavigation()];
  const commands = usePluginStore((state) => state.commands);
  const setTheme = useThemeStore((state) => state.setTheme);
  const [query, setQuery] = useState('');
  const term = useDebounced(query.trim(), 200);

  const { data: results = [], isError } = useQuery({
    queryKey: ['search', term],
    queryFn: async () => (await api.search(term)).results,
    enabled: term.length > 0,
    gcTime: 0,
  });

  const go = (path: string) => () => {
    close(true);
    navigate(path);
  };
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (item: Item) => words.every((word) => item.label.toLowerCase().includes(word));

  const pages: Item[] = visibleNavigation(permissions, superAdmin, more)
    .flatMap((group) => group.entries)
    .map((entry) => ({ id: entry.id, label: entry.label, icon: entry.icon, run: go(entry.path) }));
  if (allowedBy(permissions)({ permission: 'settings.read' })) {
    pages.push(...SETTINGS_TABS.map(([tab, label]) => ({
      id: `settings-${tab}`, label: t('Settings: {{label}}', { label: label }), icon: Settings, run: go(`/settings?tab=${tab}`),
    })));
  }
  pages.push({ id: 'profile', label: t('Profile'), icon: UserIcon, run: go('/profile') });

  const actions: Item[] = [
    ...commands.filter(mayUse(permissions)).map((command) => ({
      id: `command-${command.pluginId}-${command.id}`, label: command.label, icon: Puzzle,
      run: () => { close(true); runCommand(command, (path) => void navigate(path)); },
    })),
    ...NEW_ACTIONS.filter(allowedBy(permissions))
      .map((action) => ({ id: action.id, label: action.label, icon: action.icon, run: go(action.path) })),
    {
      id: 'website', label: t('Open website'), icon: ExternalLink,
      run: () => { close(false); window.open('/', '_blank', 'noreferrer'); },
    },
    ...THEMES.map((theme) => ({
      id: `theme-${theme}`, label: t('Theme: {{theme}}', { theme: theme }), icon: SunMoon,
      run: () => { setTheme(theme); close(false); },
    })),
  ];

  const found: Item[] = (term ? results : []).map((result) => ({
    id: `${result.kind}-${result.id}`,
    label: result.title,
    detail: [KINDS[result.kind].label, result.detail].filter(Boolean).join(' · '),
    icon: KINDS[result.kind].icon,
    run: go(resultPath(result, permissions)),
  }));

  const groups = [
    { heading: t('Results'), items: found },
    { heading: t('Go to'), items: pages.filter(matches) },
    { heading: t('Actions'), items: actions.filter(matches) },
  ];

  return (
    // The server and `matches` filter, so cmdk must not filter again
    <Command shouldFilter={false} label={t('Search')} className="bg-popover text-popover-foreground">
      <Command.Input
        value={query}
        onValueChange={setQuery}
        maxLength={100}
        placeholder={t('Search pages, media, users, or type a command')}
        className="h-12 w-full border-b bg-transparent pl-4 pr-12 text-sm outline-none placeholder:text-muted-foreground"
      />
      <Command.List className="max-h-[60vh] overflow-y-auto p-2">
        {isError && <p role="alert" className="p-2 text-sm text-destructive">{t('The search failed. Try again')}</p>}
        <Command.Empty className="p-4 text-center text-sm text-muted-foreground">{t('Nothing found')}</Command.Empty>
        {groups.filter((group) => group.items.length > 0).map((group) => (
          <Command.Group
            key={group.heading}
            heading={group.heading}
            className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-muted-foreground"
          >
            {group.items.map(({ id, label, detail, icon: Icon, run }) => (
              <Command.Item
                key={id}
                value={id}
                onSelect={run}
                className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 text-sm data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground"
              >
                <Icon aria-hidden className="h-4 w-4 shrink-0" />
                <span className="truncate">{label}</span>
                {detail && <span className="ml-auto truncate text-xs text-muted-foreground">{detail}</span>}
              </Command.Item>
            ))}
          </Command.Group>
        ))}
      </Command.List>
    </Command>
  );
}
