// Quick changes to the same value are one undo step, so that dragging a slider or typing is undone
// at once. Craft.js has no setting for this, so its history is extended in one place

import { History } from '@craftjs/utils';

/** Changes closer together than this belong together */
export const MERGE_WINDOW_MS = 1000;

type Patches = Parameters<History['add']>[0];
type Entry = History['timeline'][number];

/** One per mouse or touch press. While the pointer is down, a drag stays one step however long it takes */
let gesture = 0;
let pointerDown = false;
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', () => { gesture++; pointerDown = true; }, true);
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, () => { pointerDown = false; }, true);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The paths of the values that differ between two versions */
function differences(before: unknown, after: unknown, path: string, out: string[]): void {
  if (Object.is(before, after)) return;
  if (isObject(before) || isObject(after)) {
    const a = isObject(before) ? before : {};
    const b = isObject(after) ? after : {};
    if ((before === undefined || isObject(before)) && (after === undefined || isObject(after))) {
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) differences(a[key], b[key], `${path}.${key}`, out);
      return;
    }
  }
  if (JSON.stringify(before) !== JSON.stringify(after)) out.push(path);
}

/** Which values of elements a change touches. Null if it does anything else, such as adding one */
export function changedValues(patches: Patches, inverse: Patches): string | null {
  const paths: string[] = [];
  for (const patch of patches) {
    const [root, , data, field] = patch.path;
    if (root !== 'nodes' || data !== 'data' || (field !== 'props' && field !== 'custom')) return null;
    const key = patch.path.join('.');
    const old = inverse.find((other) => other.path.join('.') === key);
    differences(old && 'value' in old ? old.value : undefined, 'value' in patch ? patch.value : undefined, key, paths);
  }
  return paths.length > 0 ? paths.sort().join('|') : null;
}

interface Last {
  entry: Entry;
  values: string;
  time: number;
  gesture: number | null;
}

const last = new WeakMap<History, Last>();
const originalAdd = History.prototype.add;

History.prototype.add = function add(this: History, patches: Patches, inversePatches: Patches) {
  if (patches.length === 0 && inversePatches.length === 0) return;
  const values = changedValues(patches, inversePatches);
  const previous = last.get(this);
  const now = Date.now();
  const current = pointerDown ? gesture : null;
  const entry = this.timeline[this.pointer];

  if (values && previous && entry === previous.entry && this.pointer === this.timeline.length - 1
    && previous.values === values
    && (now - previous.time < MERGE_WINDOW_MS || (current !== null && previous.gesture === current))) {
    this.merge(patches, inversePatches);
    last.set(this, { entry: this.timeline[this.pointer]!, values, time: now, gesture: current });
    return;
  }

  originalAdd.call(this, patches, inversePatches);
  if (values) last.set(this, { entry: this.timeline[this.pointer]!, values, time: now, gesture: current });
  else last.delete(this);
};
