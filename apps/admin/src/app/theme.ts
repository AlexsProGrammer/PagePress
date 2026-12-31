// Light and dark theme of the admin. The builder stays light, because its canvas shows the website

import { useEffect } from 'react';
import { create } from 'zustand';

export const THEMES = ['light', 'dark', 'system'] as const;
export type Theme = typeof THEMES[number];

const KEY = 'pagepress-theme';

function stored(): Theme {
  const value = localStorage.getItem(KEY);
  return THEMES.find((theme) => theme === value) ?? 'system';
}

export const useThemeStore = create<{ theme: Theme; setTheme: (theme: Theme) => void }>((set) => ({
  theme: stored(),
  setTheme: (theme) => {
    localStorage.setItem(KEY, theme);
    set({ theme });
  },
}));

/** Apply the chosen theme while the component that calls this is shown */
export function useApplyTheme(): void {
  const theme = useThemeStore((state) => state.theme);

  useEffect(() => {
    const system = window.matchMedia?.('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && !!system?.matches);
      document.documentElement.classList.toggle('dark', dark);
      document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
    };
    apply();
    system?.addEventListener('change', apply);
    return () => {
      system?.removeEventListener('change', apply);
      document.documentElement.classList.remove('dark');
      document.documentElement.style.colorScheme = '';
    };
  }, [theme]);
}
