// Point every reference at the new IDs and file names. References are IDs as whole strings, and file
// names inside addresses, wherever they are: menus, relations, global elements, classes and images

export interface Mapping {
  ids: Map<string, string>;
  /** Base names of media files, which their smaller versions share */
  files: Map<string, string>;
}

/** IDs here are UUIDs. Anything else is not replaced, so a file cannot make `div` or a title mean something else */
export const isRemappable = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

const UPLOAD = /\/(uploads|pp-files)\/([A-Za-z0-9_-]+?)((?:-w\d+)?\.[a-z0-9]{2,5})/g;

export function remap<T>(value: T, mapping: Mapping): T {
  const walk = (one: unknown): unknown => {
    if (typeof one === 'string') {
      return mapping.ids.get(one)
        ?? one.replace(UPLOAD, (match, folder: string, base: string, rest: string) => {
          const next = mapping.files.get(base);
          return next ? `/${folder}/${next}${rest}` : match;
        });
    }
    if (Array.isArray(one)) return one.map(walk);
    if (one && typeof one === 'object') {
      return Object.fromEntries(Object.entries(one).map(([key, child]) => [key, key === 'type' || key === 'resolvedName' ? (typeof child === 'string' ? child : walk(child)) : walk(child)]));
    }
    return one;
  };
  return walk(value) as T;
}
