// PagePress v0.0.31 - 2026-12-30
// The theme as the builder reads it. Until it has loaded, the default one

import { useMemo } from 'react';
import { DEFAULT_THEME, breakpointWidths } from '@pagepress/types';
import { useGlobalSettingsStore } from './globalSettingsStore';

export function useTheme() {
  return useGlobalSettingsStore((state) => state.themeSettings) ?? DEFAULT_THEME;
}

export function useThemeBreakpoints() {
  return useTheme().breakpoints;
}

export function useBreakpointWidths() {
  const theme = useTheme();
  return useMemo(() => breakpointWidths(theme), [theme]);
}
