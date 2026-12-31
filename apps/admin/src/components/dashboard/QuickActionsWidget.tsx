// The same actions as in the "New" menu

import { Link } from 'react-router-dom';
import { NEW_ACTIONS } from '@/app/actions';
import { allowedBy } from '@/app/navigation';
import { useAuthStore } from '@/stores/auth';
import { Button } from '@/components/ui/button';
import { WidgetCard } from './WidgetCard';
import { t } from '@/i18n';

export function QuickActionsWidget() {
  const permissions = useAuthStore((state) => state.user?.permissions);
  const actions = NEW_ACTIONS.filter(allowedBy(permissions));
  if (actions.length === 0) return null;

  return (
    <WidgetCard title={t('Quick actions')}>
      <div className="flex flex-wrap gap-2">
        {actions.map(({ id, label, icon: Icon, path }) => (
          <Button key={id} variant="outline" asChild>
            <Link to={path}><Icon aria-hidden className="h-4 w-4" />{label}</Link>
          </Button>
        ))}
      </div>
    </WidgetCard>
  );
}
