// The standard view of an archive, category or search page, for sites without a template for it.
// It is built from the same blocks as a template

export type ListingKind = 'archive' | 'category' | 'search';

type Node = Record<string, unknown>;

export function listingTree(kind: ListingKind): Record<string, unknown> {
  const tree: Record<string, Node> = {};
  const add = (id: string, type: string, props: Record<string, unknown>, nodes: string[] = []) => {
    tree[id] = { type: { resolvedName: type }, props, nodes };
    for (const child of nodes) tree[child]!.parent = id;
    return id;
  };
  const bound = (field: string, fallback = '') => ({ field, fallback });

  const top = [
    add('title', 'Heading', { level: 1, text: 'Search', dynamicBindings: { text: bound('archive.title', 'Search') } }),
    ...(kind === 'search' ? [add('search', 'SiteSearch', {})] : []),
  ];
  const item = add('item', 'Div', { padding: '0px' }, [
    add('item-title', 'Heading', {
      level: 3, text: '', dynamicBindings: { text: bound('item.title'), linkUrl: bound('item.url') },
    }),
    add('item-date', 'Text', { text: '', dynamicBindings: { text: bound('item.date') } }),
  ]);
  const none = add('none', 'NoResults', {}, [add('none-text', 'Text', { text: 'Nothing was found.' })]);
  const loop = add('loop', 'QueryLoop', {
    source: 'current', pagination: 'numbers', limit: 12, sortBy: 'publishedAt', columns: 1, gap: 24,
  }, [item, none]);
  add('ROOT', 'Container', {}, [...top, loop]);
  return tree;
}
