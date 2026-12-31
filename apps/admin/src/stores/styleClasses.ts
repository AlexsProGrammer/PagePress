// PagePress v0.0.34 - 2026-12-30
// The style classes of the builder: loaded from the API, edited in the inspector and saved back.
// An earlier version kept them in the browser; they can be imported once

import { create } from 'zustand';
import { toast } from 'sonner';
import {
  STYLE_CLASS_CATEGORIES,
  sanitizeClassName,
  type StyleBag,
  type StyleClass,
  type StyleClassCategory,
  type StyleClassUsage,
} from '@pagepress/types';
import { api } from '@/api';
import { t } from '@/i18n';

/** Where the earlier version kept the classes, in the browser's storage */
export const LOCAL_CLASSES_KEY = 'pagepress-css-classes';

/** A class edit is saved this long after the last change, so that a drag is one request */
const SAVE_DELAY_MS = 400;

interface StyleClassState {
  classes: StyleClass[];
  loaded: boolean;
  loadError: string | null;
  /** The class whose styling the inspector edits. Null: the element itself */
  editingId: string | null;
  /** How many elements apply each class, for the class being edited and the manager */
  usage: Record<string, StyleClassUsage>;

  load: () => Promise<void>;
  create: (name: string, options?: { label?: string; category?: StyleClassCategory; styling?: StyleBag }) => Promise<StyleClass | null>;
  /** Changes the styling at once in the builder, and saves it shortly after */
  setStyling: (id: string, styling: StyleBag) => void;
  remove: (id: string) => Promise<boolean>;
  /** Renames a class. Elements keep it, because they store its ID */
  rename: (id: string, name: string) => Promise<boolean>;
  refreshUsage: (id: string) => Promise<void>;
  setEditing: (id: string | null) => void;
}

const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();

export const useStyleClassStore = create<StyleClassState>()((set, get) => {
  const save = async (id: string) => {
    saveTimers.delete(id);
    const cls = get().classes.find((c) => c.id === id);
    if (!cls) return;
    try {
      const { styleClass } = await api.styleClasses.update(id, { styling: cls.styling });
      set((state) => ({ classes: state.classes.map((c) => (c.id === id ? styleClass : c)) }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('The class could not be saved'));
      await get().load();
    }
  };

  return {
    classes: [],
    loaded: false,
    loadError: null,
    editingId: null,
    usage: {},

    load: async () => {
      try {
        const { styleClasses } = await api.styleClasses.list();
        set({ classes: styleClasses, loaded: true, loadError: null });
      } catch (error) {
        set({ loaded: true, loadError: error instanceof Error ? error.message : t('The classes could not be loaded') });
      }
    },

    create: async (name, options = {}) => {
      const cleanName = sanitizeClassName(name);
      if (!cleanName) {
        toast.error(t('A class needs a name with letters or digits'));
        return null;
      }
      try {
        const { styleClass } = await api.styleClasses.create({
          name: cleanName,
          label: options.label?.trim() || cleanName,
          category: options.category,
          styling: options.styling ?? {},
        });
        set((state) => ({ classes: [...state.classes, styleClass].sort((a, b) => a.name.localeCompare(b.name)) }));
        return styleClass;
      } catch (error) {
        toast.error(error instanceof Error ? error.message : t('The class could not be created'));
        return null;
      }
    },

    setStyling: (id, styling) => {
      set((state) => ({
        classes: state.classes.map((c) => (c.id === id ? { ...c, styling, updatedAt: new Date().toISOString() } : c)),
      }));
      clearTimeout(saveTimers.get(id));
      saveTimers.set(id, setTimeout(() => void save(id), SAVE_DELAY_MS));
    },

    remove: async (id) => {
      try {
        await api.styleClasses.delete(id);
        clearTimeout(saveTimers.get(id));
        saveTimers.delete(id);
        set((state) => ({
          classes: state.classes.filter((c) => c.id !== id),
          editingId: state.editingId === id ? null : state.editingId,
        }));
        return true;
      } catch (error) {
        toast.error(error instanceof Error ? error.message : t('The class could not be deleted'));
        return false;
      }
    },

    rename: async (id, name) => {
      const cleanName = sanitizeClassName(name);
      if (!cleanName) {
        toast.error(t('A class needs a name with letters or digits'));
        return false;
      }
      try {
        const { styleClass } = await api.styleClasses.update(id, { name: cleanName });
        set((state) => ({
          classes: state.classes
            .map((c) => (c.id === id ? styleClass : c))
            .sort((a, b) => a.name.localeCompare(b.name)),
        }));
        return true;
      } catch (error) {
        toast.error(error instanceof Error ? error.message : t('The class could not be renamed'));
        return false;
      }
    },

    refreshUsage: async (id) => {
      try {
        const { usage } = await api.styleClasses.usage(id);
        set((state) => ({ usage: { ...state.usage, [id]: usage } }));
      } catch {
        // The count is only shown; without it the class still works
      }
    },

    setEditing: (id) => {
      set({ editingId: id });
      if (id) void get().refreshUsage(id);
    },
  };
});

/** The classes an earlier version kept in the browser, converted to the current shape. Not stored yet */
export function readLocalStyleClasses(): Array<{ name: string; label: string; category: StyleClassCategory; styling: StyleBag }> {
  try {
    const raw = window.localStorage.getItem(LOCAL_CLASSES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { state?: { classes?: unknown } };
    const list = Array.isArray(parsed.state?.classes) ? parsed.state.classes : [];

    return list.flatMap((item) => {
      if (typeof item !== 'object' || item === null) return [];
      const entry = item as { name?: unknown; label?: unknown; category?: unknown; styling?: unknown };
      if (typeof entry.name !== 'string') return [];
      const name = sanitizeClassName(entry.name);
      if (!name) return [];
      const category = STYLE_CLASS_CATEGORIES.find((c) => c === entry.category) ?? 'custom';
      const styling = typeof entry.styling === 'object' && entry.styling !== null ? entry.styling : {};
      return [{
        name,
        label: typeof entry.label === 'string' && entry.label.trim() ? entry.label : name,
        category,
        // The browser kept only the look of the element, which is the base of a class
        styling: { advancedStyling: styling as StyleBag['advancedStyling'] },
      }];
    });
  } catch {
    return [];
  }
}

/**
 * Creates the classes that were kept in the browser, then removes them from the browser. Names
 * that exist already are skipped and reported. Nothing is removed if the request fails
 */
export async function importLocalStyleClasses(): Promise<{ count: number; skipped: string[] } | null> {
  const classes = readLocalStyleClasses();
  if (classes.length === 0) {
    window.localStorage.removeItem(LOCAL_CLASSES_KEY);
    return { count: 0, skipped: [] };
  }
  try {
    const result = await api.styleClasses.import(classes);
    window.localStorage.removeItem(LOCAL_CLASSES_KEY);
    await useStyleClassStore.getState().load();
    return { count: result.count, skipped: result.skipped };
  } catch (error) {
    toast.error(error instanceof Error ? error.message : t('The classes could not be imported'));
    return null;
  }
}
