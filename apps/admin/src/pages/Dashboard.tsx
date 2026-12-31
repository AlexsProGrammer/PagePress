// The dashboard: the widgets that the user may see

import { PageHeader } from '@/components/admin/PageHeader';
import { DASHBOARD_WIDGETS } from '@/app/dashboard';
import { allowedBy } from '@/app/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PluginBoundary } from '@/plugins/PluginBoundary';
import { mayUse, usePluginStore } from '@/plugins/store';
import { useAuthStore } from '@/stores/auth';
import { t } from '@/i18n';

export function DashboardPage() {
  const user = useAuthStore((state) => state.user);

  const widgets = usePluginStore((state) => state.widgets).filter(mayUse(user?.permissions));

  return (
    <div className="space-y-6">
      <PageHeader title={t('Welcome back, {{username}}!', { username: user?.username })} description={t('Pick up where you left off.')} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {DASHBOARD_WIDGETS.filter(allowedBy(user?.permissions)).map(({ id, size, component: Widget }) => (
          // A widget that renders nothing takes no place
          <div key={id} className={`min-w-0 empty:hidden ${size === 'full' ? 'lg:col-span-2' : ''}`}>
            <Widget />
          </div>
        ))}
        {widgets.map(({ pluginId, pluginName, id, title, size, component: Widget }) => (
          <Card key={`${pluginId}/${id}`} className={`min-w-0 ${size === 'full' ? 'lg:col-span-2' : ''}`}>
            <CardHeader><CardTitle>{title}</CardTitle></CardHeader>
            <CardContent>
              <PluginBoundary pluginId={pluginId} pluginName={pluginName}><Widget /></PluginBoundary>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
