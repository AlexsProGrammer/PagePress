import { useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { ExternalLink, LogOut, Menu, PanelLeftClose, PanelLeftOpen, Plus, Search, User as UserIcon } from 'lucide-react';
import { roleLabel } from '@pagepress/types';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAuthStore } from '@/stores/auth';
import { NEW_ACTIONS } from './actions';
import { allowedBy } from './navigation';
import { THEMES, useThemeStore, type Theme } from './theme';
import { useSiteName } from './useSiteName';
import { t } from '@/i18n';

const THEME_LABELS: Record<Theme, string> = { light: t('Light'), dark: t('Dark'), system: t('System') };

interface TopBarProps {
  collapsed: boolean;
  onToggleSidebar: () => void;
  onOpenMenu: () => void;
  onOpenSearch: () => void;
}

export function TopBar({ collapsed, onToggleSidebar, onOpenMenu, onOpenSearch }: TopBarProps) {
  const { user, logout } = useAuthStore();
  const { theme, setTheme } = useThemeStore();
  const navigate = useNavigate();
  const siteName = useSiteName();
  const newActions = NEW_ACTIONS.filter(allowedBy(user?.permissions));

  // A closing menu takes the focus back to its button. After going to a page it belongs to the heading
  const leaving = useRef(false);
  const go = (path: string) => {
    leaving.current = true;
    navigate(path);
  };
  const keepFocus = (event: Event) => {
    if (leaving.current) event.preventDefault();
    leaving.current = false;
  };

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-1 border-b bg-background px-2 sm:gap-2 sm:px-4">
      <Button variant="ghost" size="icon" className="lg:hidden" onClick={onOpenMenu} aria-label={t('Open menu')}>
        <Menu />
      </Button>
      <Button
        variant="ghost" size="icon" className="hidden lg:inline-flex" onClick={onToggleSidebar}
        aria-label={collapsed ? t('Expand sidebar') : t('Collapse sidebar')}
      >
        {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
      </Button>
      <a href="/" target="_blank" rel="noreferrer" className="flex min-w-0 items-center gap-1 rounded-md px-2 py-1 text-sm font-medium hover:bg-muted">
        <span className="truncate">{siteName}</span>
        <ExternalLink aria-hidden className="h-3.5 w-3.5 shrink-0" />
        <span className="sr-only">{t('(opens the website in a new tab)')}</span>
      </a>

      <div className="ml-auto flex items-center gap-1 sm:gap-2">
        <Button variant="outline" size="sm" onClick={onOpenSearch} aria-keyshortcuts="Control+K Meta+K">
          <Search />
          <span className="sr-only sm:not-sr-only">{t('Search')}</span>
          <kbd className="hidden text-xs text-muted-foreground sm:inline">Ctrl K</kbd>
        </Button>

        {newActions.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm">
                <Plus />
                <span className="sr-only sm:not-sr-only">{t('New')}</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" onCloseAutoFocus={keepFocus}>
              {newActions.map(({ id, label, icon: Icon, path }) => (
                <DropdownMenuItem key={id} onSelect={() => go(path)}>
                  <Icon aria-hidden /> {label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="rounded-full bg-muted" aria-label={t('User menu')}>
              {user?.username?.charAt(0).toUpperCase() || '?'}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56" onCloseAutoFocus={keepFocus}>
            <DropdownMenuLabel>
              <span className="block truncate">{user?.username}</span>
              {user && (
                <span className="block text-xs font-normal text-muted-foreground">{t(roleLabel(user.role, user.roleName))}</span>
              )}
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => go('/profile')}>
              <UserIcon aria-hidden />{' '}{t('Profile')}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-xs text-muted-foreground">{t('Theme')}</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={theme} onValueChange={(value) => setTheme(value as Theme)}>
              {THEMES.map((value) => (
                <DropdownMenuRadioItem key={value} value={value}>{THEME_LABELS[value]}</DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => void logout().then(() => navigate('/login'))}>
              <LogOut aria-hidden />{' '}{t('Logout')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
