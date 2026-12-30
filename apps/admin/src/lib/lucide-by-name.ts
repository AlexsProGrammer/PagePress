// PagePress v0.0.38 - 2026-12-30
// Lucide icons by their name. Each icon is loaded when it is first shown, so the builder does not
// carry the whole icon set (plan 19). Stored content keeps the names it always had, such as "Share2"

import { createElement, useEffect, useSyncExternalStore, type ComponentType } from 'react';
import type { LucideProps } from 'lucide-react';
import dynamicIconImports from 'lucide-react/dynamicIconImports';

type IconComponent = ComponentType<LucideProps>;
type IconLoader = () => Promise<{ default: IconComponent }>;

const loaders = dynamicIconImports as Record<string, IconLoader>;
const loadedIcons = new Map<string, IconComponent>();
const requested = new Set<string>();
const listeners = new Set<() => void>();

/** `ArrowLeft` becomes `arrow-left`, `Share2` becomes `share-2`: the names lucide-react uses for its imports */
export function lucideKey(name: string): string {
  return name
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2') // XCircle -> X-Circle
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2') // ArrowLeft -> Arrow-Left
    .replace(/([a-zA-Z])(\d)/g, '$1-$2') // Share2 -> Share-2
    .toLowerCase();
}

/** Whether an icon with this name exists. Synchronous, so the caller knows before the icon has loaded */
export function hasLucideIcon(name: string | undefined): boolean {
  return !!name && Object.hasOwn(loaders, lucideKey(name));
}

/** Start loading an icon. Once it is there, the components that show it are rendered again */
function preload(name: string): void {
  if (requested.has(name) || !hasLucideIcon(name)) return;
  requested.add(name);
  loaders[lucideKey(name)]!().then((module) => {
    loadedIcons.set(name, module.default);
    listeners.forEach((listener) => listener());
  });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The icon component once it has loaded, otherwise null */
export function useLucideIcon(name: string | undefined): IconComponent | null {
  useEffect(() => {
    if (name) preload(name);
  }, [name]);
  return useSyncExternalStore(
    subscribe,
    () => (name ? loadedIcons.get(name) ?? null : null),
    () => null,
  );
}

/** Shows the icon with this name. Nothing is shown until it has loaded, and for a name that does not exist */
export function LucideByName({ name, ...props }: { name: string } & LucideProps) {
  const Icon = useLucideIcon(name);
  return Icon ? createElement(Icon, props) : null;
}
