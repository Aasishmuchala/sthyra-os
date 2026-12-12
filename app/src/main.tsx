import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource-variable/manrope';
import { App } from './App';
import { Button, Notice } from './components';
import type { GuardClient } from './guard/client';
import type { SthyraBridge } from './guard/bridge';
import { createRemoteGuard } from './guard/remote';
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

const root = createRoot(document.getElementById('root')!);

function render(guard: GuardClient) {
  root.render(
    <StrictMode>
      <App guard={guard} initialTheme={initialTheme} />
    </StrictMode>,
  );
}

/** Under the Electron shell only: which Guard the page renders with, read by the shell's --smoke check. */
function markShellGuard(guard: GuardClient) {
  let methods = 0;
  for (const member of Object.values(guard)) {
    if (member && typeof member === 'object') methods += Object.values(member).filter((value) => typeof value === 'function').length;
  }
  document.documentElement.dataset.guardSource = guard.source ?? 'sample';
  document.documentElement.dataset.guardMethods = String(methods);
}

/** The Electron shell with a Guard process: build the Guard client from what that Guard says it answers. */
function startOnGuard(bridge: SthyraBridge) {
  bridge.describe().then(
    (description) => {
      const guard = createRemoteGuard({
        description,
        invoke: (method, args) => bridge.invoke(method, args),
        subscribe: (listener) => bridge.onEvent(listener),
      });
      markShellGuard(guard);
      render(guard);
    },
    () => {
      root.render(
        <StrictMode>
          <div style={{ padding: 'var(--space-7)', maxWidth: 640 }}>
            <Notice
              tone="danger"
              title="The Guard did not start"
              actions={
                <Button onClick={() => startOnGuard(bridge)}>
                  Try again
                </Button>
              }
            >
              Sthyra OS cannot show anything until its Guard is running on this workstation.
            </Notice>
          </div>
        </StrictMode>,
      );
    },
  );
}

const bridge = window.sthyra;
if (bridge && bridge.mode !== 'sample') {
  startOnGuard(bridge);
} else {
  // Sample data only: nothing here talks to 3ds Max.
  const guard = createSampleGuard({ initialTheme, ...sampleSwitches(window.location.search) });
  if (bridge) markShellGuard(guard);
  render(guard);
}
