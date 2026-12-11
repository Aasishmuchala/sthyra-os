import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource-variable/manrope';
import { App } from './App';
import { createSampleGuard, type SampleGuardOptions } from './guard/sample';
import { readStoredTheme } from './shell/ThemeProvider';

const initialTheme = readStoredTheme() ?? 'light';
document.documentElement.dataset.theme = initialTheme;

/**
 * Sample switches, read once from the query before the hash (for example `?fail=scene#/projects/veranza/scene`):
 * `fail=<member,member>` makes those Guard members answer an error, `slow=1` keeps loading states on screen,
 * `first-run=1` starts with set-up not done. Nothing in the app shows or links them.
 */
function sampleSwitches(search: string): SampleGuardOptions {
  const query = new URLSearchParams(search);
  const options: SampleGuardOptions = {};
  const fail = (query.get('fail') ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
  if (fail.length) options.failAreas = fail;
  if (query.get('slow') === '1') options.latencyMs = 600000;
  if (query.get('first-run') === '1') options.setupComplete = false;
  return options;
}

// Sample data only: nothing here talks to 3ds Max.
const guard = createSampleGuard({ initialTheme, ...sampleSwitches(window.location.search) });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App guard={guard} initialTheme={initialTheme} />
  </StrictMode>,
);
