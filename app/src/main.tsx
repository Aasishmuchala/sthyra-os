import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource-variable/manrope';
import { App } from './App';
import { createSampleGuard } from './guard/sample';
import { readStoredTheme } from './shell/ThemeProvider';

const initialTheme = readStoredTheme() ?? 'light';
document.documentElement.dataset.theme = initialTheme;

// Sample data only: nothing here talks to 3ds Max.
const guard = createSampleGuard({ initialTheme });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App guard={guard} initialTheme={initialTheme} />
  </StrictMode>,
);
