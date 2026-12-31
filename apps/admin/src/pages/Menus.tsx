// The navigation menus of the site

import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/api';
import { menuKeys } from '@/api/menus';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { ErrorState } from '@/components/admin/ErrorState';
import { PageHeader } from '@/components/admin/PageHeader';
import { MenuEditor } from '@/components/menus/MenuEditor';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { errorMessage } from '@/lib/format';
import { t } from '@/i18n';
import { LanguageBadge, TranslationsButton } from '@/components/Translations';

export function MenusPage() {
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const menus = useQuery({ queryKey: menuKeys.list, queryFn: async () => (await api.menus.list()).menus });
  const selected = params.get('menu') ?? menus.data?.[0]?.id ?? '';
  const menu = useQuery({
    queryKey: menuKeys.detail(selected),
    queryFn: async () => (await api.menus.get(selected)).menu,
    enabled: !!selected,
    // The editor holds its own copy while it is open
    refetchOnWindowFocus: false,
    gcTime: 0,
  });
  const [name, setName] = useState('');
  const [deleting, setDeleting] = useState(false);

  const create = useMutation({
    mutationFn: async () => (await api.menus.create(name.trim())).menu,
    onSuccess: (created) => {
      setName('');
      void client.invalidateQueries({ queryKey: menuKeys.list, exact: true });
      setParams({ menu: created.id });
    },
    onError: (error) => toast.error(errorMessage(error, t('The menu could not be created'))),
  });
  const destroy = useMutation({
    mutationFn: () => api.menus.delete(selected),
    onSuccess: () => {
      setDeleting(false);
      setParams({});
      void client.invalidateQueries({ queryKey: menuKeys.list, exact: true });
      toast.success(t('Menu deleted'));
    },
    onError: (error) => toast.error(errorMessage(error, t('The menu could not be deleted'))),
  });

  return (
    <div className="space-y-6">
      <PageHeader title={t('Menus')} description={t('Navigation for the Nav Menu block')}>
        <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); create.mutate(); }}>
          <Input aria-label={t('New menu')} placeholder={t('Name of a new menu')} required maxLength={100} value={name}
            onChange={(event) => setName(event.target.value)} />
          <Button type="submit" loading={create.isPending}>{t('Create menu')}</Button>
        </form>
      </PageHeader>

      {menus.error && <ErrorState message={errorMessage(menus.error, t('Failed to load the menus'))} onRetry={() => void menus.refetch()} />}
      {menus.data?.length === 0 && <p className="text-muted-foreground">{t('There is no menu yet.')}</p>}
      {!!menus.data?.length && (
        <div className="flex flex-wrap items-center gap-2">
          {menus.data.map((one) => (
            <Button key={one.id} variant={one.id === selected ? 'secondary' : 'ghost'} aria-pressed={one.id === selected}
              onClick={() => setParams({ menu: one.id })}>
              {one.name}
              <LanguageBadge locale={one.locale} />
            </Button>
          ))}
          {selected && (
            <span className="ml-auto flex gap-2">
              <TranslationsButton kind="menu" id={selected} title={menus.data.find((one) => one.id === selected)?.name ?? ''} onOpen={(id) => setParams({ menu: id })} />
              <Button variant="outline" onClick={() => setDeleting(true)}>{t('Delete menu')}</Button>
            </span>
          )}
        </div>
      )}
      {menu.error && <ErrorState message={errorMessage(menu.error, t('Failed to load the menu'))} onRetry={() => void menu.refetch()} />}
      {menu.data && menu.data.id === selected && <MenuEditor key={menu.data.id} menu={menu.data} />}

      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={t('Delete this menu?')}
        description={t('Places that show it stay empty. This cannot be undone.')}
        confirmLabel={t('Delete')}
        busy={destroy.isPending}
        onConfirm={() => destroy.mutate()}
      />
    </div>
  );
}
