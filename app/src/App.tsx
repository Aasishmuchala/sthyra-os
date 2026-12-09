import { useState } from 'react';
import { HashRouter } from 'react-router';
import type { GuardClient } from './guard/client';
import type { Theme } from './guard/types';
import { GuardProvider } from './guard/react';
import { createSampleGuard } from './guard/sample';
import { ThemeProvider } from './shell/ThemeProvider';
import { ToastProvider } from './components';
import { AppRoutes } from './routes';
import './styles/tokens.css';
import './styles/base.css';

export interface AppProps {
  /** The Guard to use. Tests pass a zero-latency sample Guard; the real app will pass the real one. */
  guard?: GuardClient;
  initialTheme?: Theme;
}

export function App({ guard, initialTheme }: AppProps) {
  const [ownGuard] = useState<GuardClient>(() => guard ?? createSampleGuard({ initialTheme }));
  return (
    <GuardProvider guard={guard ?? ownGuard}>
      <ThemeProvider initialTheme={initialTheme}>
        <ToastProvider>
          <HashRouter>
            <AppRoutes />
          </HashRouter>
        </ToastProvider>
      </ThemeProvider>
    </GuardProvider>
  );
}
