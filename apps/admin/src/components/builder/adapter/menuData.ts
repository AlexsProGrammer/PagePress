// What the canvas shows in place of the data the server loads for menus and breadcrumbs

import { useQuery } from '@tanstack/react-query';
import { textProp, type BreadcrumbsData, type MenuData, type Props } from '@pagepress/blocks';
import { api } from '@/api';
import { menuKeys } from '@/api/menus';
import { t } from '@/i18n';

export function useMenuData(props: Props): MenuData | undefined {
  const id = textProp(props.menu, '');
  const { data } = useQuery({
    queryKey: menuKeys.preview(id),
    queryFn: async () => (await api.menus.preview(id)).items,
    enabled: !!id,
  });
  // No script runs on the canvas, so the widths are never used
  return data && { items: data, mobileWidth: 0, widths: { tablet: 0, mobile: 0 } };
}

const SAMPLE: BreadcrumbsData = {
  items: [{ label: t('Home'), url: '/' }, { label: t('Parent page'), url: '#' }, { label: t('This page'), url: null }],
};

export function useSampleTrail(): BreadcrumbsData {
  return SAMPLE;
}
