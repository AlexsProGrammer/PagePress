// The dashboard: the widgets that the user may see

import { PageHeader } from '@/components/admin/PageHeader';
import { DASHBOARD_WIDGETS } from '@/app/dashboard';
import { allowedBy } from '@/app/navigation';
import { useAuthStore } from '@/stores/auth';

export function DashboardPage() {
  const user = useAuthStore((state) => state.user);

  return (
    <div className="space-y-6">
      <PageHeader title={`Welcome back, ${user?.username}!`} description="Pick up where you left off." />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {DASHBOARD_WIDGETS.filter(allowedBy(user?.permissions)).map(({ id, size, component: Widget }) => (
          // A widget that renders nothing takes no place
          <div key={id} className={`min-w-0 empty:hidden ${size === 'full' ? 'lg:col-span-2' : ''}`}>
            <Widget />
          </div>
        ))}
      </div>
    </div>
  );
}
