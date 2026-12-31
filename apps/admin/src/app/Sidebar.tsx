import { NavLink } from 'react-router-dom';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useAuthStore } from '@/stores/auth';
import { cn } from '@/lib/utils';
import { usePluginNavigation } from '@/plugins/navigation';
import { useContentNavigation } from './contentNavigation';
import { BRAND_ICON as Brand, visibleNavigation } from './navigation';
import { t } from '@/i18n';

/** The entries of the navigation. `collapsed` shows the icons only, with the name as a tooltip */
export function Sidebar({ collapsed = false, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const permissions = useAuthStore((state) => state.user?.permissions);
  const superAdmin = useAuthStore((state) => state.user?.role === 'super_admin');
  const more = [...usePluginNavigation(), ...useContentNavigation()];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className={cn('flex h-14 shrink-0 items-center gap-2 border-b', collapsed ? 'justify-center' : 'px-4')}>
        <Brand aria-hidden className="h-6 w-6" />
        <span className={cn('text-lg font-bold', collapsed && 'sr-only')}>{t('PagePress')}</span>
      </div>
      <nav aria-label={t('Main')} className="flex-1 overflow-y-auto p-2">
        {visibleNavigation(permissions, superAdmin, more).map((group) => (
          <div key={group.id} className="mb-3">
            {group.label && (
              <p className={cn(
                'px-3 pb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground',
                collapsed && 'sr-only',
              )}>
                {group.label}
              </p>
            )}
            <ul className="space-y-1">
              {group.entries.map(({ id, label, icon: Icon, path }) => {
                const link = (
                  <NavLink
                    to={path}
                    onClick={onNavigate}
                    className={({ isActive }) => cn(
                      'flex h-9 items-center gap-3 rounded-md text-sm transition-colors',
                      collapsed ? 'justify-center' : 'px-3',
                      isActive
                        ? 'bg-primary text-primary-foreground'
                        : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                    )}
                  >
                    <Icon aria-hidden className="h-4 w-4 shrink-0" />
                    <span className={cn(collapsed && 'sr-only')}>{label}</span>
                  </NavLink>
                );
                if (!collapsed) return <li key={id}>{link}</li>;
                return (
                  <li key={id}>
                    <Tooltip>
                      {/* A wrapper, because the trigger would turn the link's class function into a string */}
                      <TooltipTrigger asChild><div>{link}</div></TooltipTrigger>
                      <TooltipContent side="right">{label}</TooltipContent>
                    </Tooltip>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
    </div>
  );
}
