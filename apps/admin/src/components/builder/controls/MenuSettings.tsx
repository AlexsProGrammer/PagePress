// Which menu a Nav Menu block shows

import { useQuery } from '@tanstack/react-query';
import type { Props } from '@pagepress/blocks';
import { api } from '@/api';
import { menuKeys } from '@/api/menus';
import { Label } from '@/components/ui/label';
import type { SetProp } from './ControlRenderer';
import { t } from '@/i18n';

export function MenuSettings({ props, setProp }: { props: Props; setProp: SetProp }) {
  const menus = useQuery({ queryKey: menuKeys.list, queryFn: async () => (await api.menus.list()).menus });
  const value = typeof props.menu === 'string' ? props.menu : '';
  return (
    <div className="space-y-1">
      <Label className="text-xs" htmlFor="nav-menu">{t('Menu')}</Label>
      <select
        id="nav-menu"
        className="h-8 w-full rounded-md border bg-background px-2 text-xs"
        value={value}
        onChange={(event) => setProp((p) => { p.menu = event.target.value; })}
      >
        <option value="">{t('Choose a menu')}</option>
        {(menus.data ?? []).map((menu) => <option key={menu.id} value={menu.id}>{menu.name}</option>)}
      </select>
      <p className="text-xs text-muted-foreground">{t('Menus are made under “Menus” in the admin.')}</p>
    </div>
  );
}
