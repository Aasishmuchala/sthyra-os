import { createContext, useContext, useEffect, type ReactNode } from 'react';
import type { Theme } from '../guard/types';
import { useGuardQuery } from '../guard/react';
import './ThemeProvider.css';

export const THEME_STORAGE_KEY = 'sthyra-os.theme';

const ThemeContext = createContext<Theme>('light');

/** Reads the theme from Settings, sets data-theme on <html> and mirrors it to localStorage. */
export function ThemeProvider({ initialTheme = 'light', children }: { initialTheme?: Theme; children: ReactNode }) {
  const settings = useGuardQuery((g) => g.settings.get(), [], ['settings']);
  const theme: Theme = settings.data?.theme ?? initialTheme;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // storage unavailable: the theme still applies for this session
    }
  }, [theme]);

  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  return useContext(ThemeContext);
}

/** The stored theme, read before the app mounts so the first paint is right. */
export function readStoredTheme(): Theme | undefined {
  try {
    const value = window.localStorage.getItem(THEME_STORAGE_KEY);
    return value === 'dark' || value === 'light' ? value : undefined;
  } catch {
    return undefined;
  }
}
