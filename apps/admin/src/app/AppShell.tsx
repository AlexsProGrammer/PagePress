// The frame of every admin page: sidebar, top bar and content

import { SafeModeBanner } from './SafeModeBanner';
import { useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { TooltipProvider } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { loadAdminPlugins } from '@/plugins/loader';
import { CommandPalette } from './CommandPalette';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';
import { useApplyTheme } from './theme';
import { t } from '@/i18n';

const COLLAPSED_KEY = 'pagepress-sidebar-collapsed';

export function AppShell() {
  useApplyTheme();
  useEffect(() => { void loadAdminPlugins(); }, []);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSED_KEY) === 'true');
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // The slide-in menu does not exist on a wide screen
  useEffect(() => {
    const wide = window.matchMedia?.('(min-width: 1024px)');
    const close = () => { if (wide?.matches) setMenuOpen(false); };
    wide?.addEventListener('change', close);
    return () => wide?.removeEventListener('change', close);
  }, []);

  const toggle = () => {
    localStorage.setItem(COLLAPSED_KEY, String(!collapsed));
    setCollapsed(!collapsed);
  };

  return (
    <TooltipProvider delayDuration={200}>
      <div className="min-h-screen bg-background text-foreground">
        <a
          href="#main"
          className="sr-only z-50 rounded-md bg-primary px-3 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:left-2 focus:top-2"
          onClick={(event) => {
            // The router would treat the fragment as a new address
            event.preventDefault();
            document.getElementById('main')?.focus();
          }}
        >
          {t('Skip to content')}
        </a>

        <aside className={cn('fixed inset-y-0 left-0 hidden border-r bg-card lg:block', collapsed ? 'w-16' : 'w-60')}>
          <Sidebar collapsed={collapsed} />
        </aside>

        <DialogPrimitive.Root open={menuOpen} onOpenChange={setMenuOpen}>
          <DialogPrimitive.Portal>
            <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60" />
            <DialogPrimitive.Content
              aria-describedby={undefined}
              className="fixed inset-y-0 left-0 z-50 w-64 max-w-[85vw] border-r bg-card shadow-xl"
              // The page that was chosen takes the focus, not the menu button
              onCloseAutoFocus={(event) => {
                if (document.activeElement?.tagName === 'H1') event.preventDefault();
              }}
            >
              <DialogPrimitive.Title className="sr-only">{t('Menu')}</DialogPrimitive.Title>
              <Sidebar onNavigate={() => setMenuOpen(false)} />
              <DialogPrimitive.Close asChild>
                <Button variant="ghost" size="icon" className="absolute right-2 top-2" aria-label={t('Close menu')}>
                  <X />
                </Button>
              </DialogPrimitive.Close>
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        </DialogPrimitive.Root>

        <div className={cn('flex min-h-screen min-w-0 flex-col', collapsed ? 'lg:pl-16' : 'lg:pl-60')}>
          <TopBar
            collapsed={collapsed}
            onToggleSidebar={toggle}
            onOpenMenu={() => setMenuOpen(true)}
            onOpenSearch={() => setSearchOpen(true)}
          />
          <main id="main" tabIndex={-1} className="w-full min-w-0 max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
            <SafeModeBanner />
            <Outlet />
          </main>
        </div>

        <CommandPalette open={searchOpen} onOpenChange={setSearchOpen} />
      </div>
    </TooltipProvider>
  );
}
