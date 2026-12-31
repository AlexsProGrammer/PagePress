// The widgets of the dashboard as data, in the order they are shown. Plugins will add their own here

import type { ComponentType } from 'react';
import type { Permission } from '@pagepress/types';
import { AttentionWidget } from '@/components/dashboard/AttentionWidget';
import { ChecklistWidget } from '@/components/dashboard/ChecklistWidget';
import { DraftsWidget, RecentWidget } from '@/components/dashboard/PageWidgets';
import { QuickActionsWidget } from '@/components/dashboard/QuickActionsWidget';

export interface DashboardWidget {
  id: string;
  /** What the widget needs to be useful. The API checks it again */
  permission?: Permission;
  size: 'half' | 'full';
  /** A widget with nothing to say renders nothing */
  component: ComponentType;
}

export const DASHBOARD_WIDGETS: readonly DashboardWidget[] = [
  { id: 'attention', size: 'full', component: AttentionWidget },
  { id: 'quick-actions', size: 'full', component: QuickActionsWidget },
  { id: 'checklist', permission: 'settings.update', size: 'full', component: ChecklistWidget },
  { id: 'recent', permission: 'pages.update', size: 'half', component: RecentWidget },
  { id: 'drafts', permission: 'pages.read', size: 'half', component: DraftsWidget },
];
