// The window's only way to the Guard: exactly the SthyraBridge of src/guard/bridge.ts, as `window.sthyra`.
// Sandboxed, so it may require nothing but 'electron': the channel names repeat bridge.ts's CHANNELS (a test keeps
// them equal), and the mode comes from the `--sthyra-mode=` argument main.ts adds. The IPC event object never
// reaches the page.

import { contextBridge, ipcRenderer } from 'electron';
import type { GuardDescription, GuardProcessState, SthyraBridge, WireReply } from '../src/guard/bridge.js';
import type { GuardEvent } from '../src/guard/types.js';

const MODES: readonly SthyraBridge['mode'][] = ['sample', 'stand-in', 'carrier'];
const modeArgument = process.argv.find((arg) => arg.startsWith('--sthyra-mode='));
const mode = MODES.find((name) => modeArgument === `--sthyra-mode=${name}`) ?? 'sample';

/**
 * One IPC listener per channel, handing only the payload to the page's listeners. With `replayLast`, a listener that
 * joins late first hears the last value sent (the Guard's state, sent before the page has subscribed).
 */
function listeners<T>(channel: string, replayLast = false): (listener: (value: T) => void) => () => void {
  const set = new Set<(value: T) => void>();
  let last: { value: T } | null = null;
  const tell = (listener: (value: T) => void, value: T) => {
    try {
      listener(value);
    } catch {
      // One listener's failure does not keep the others from hearing.
    }
  };
  ipcRenderer.on(channel, (_event, value: T) => {
    if (replayLast) last = { value };
    for (const listener of [...set]) tell(listener, value);
  });
  return (listener) => {
    set.add(listener);
    const known = last;
    if (known) queueMicrotask(() => set.has(listener) && tell(listener, known.value));
    return () => {
      set.delete(listener);
    };
  };
}

const bridge: SthyraBridge = {
  mode,
  describe: () => ipcRenderer.invoke('sthyra:describe') as Promise<GuardDescription>,
  invoke: (method, args) => ipcRenderer.invoke('sthyra:invoke', method, args) as Promise<WireReply>,
  onEvent: listeners<GuardEvent>('sthyra:event'),
  onGuardState: listeners<GuardProcessState>('sthyra:guard-state', true),
  pickFile: (options) => ipcRenderer.invoke('sthyra:pick-file', options) as Promise<string | null>,
  pickFolder: (options) => ipcRenderer.invoke('sthyra:pick-folder', options) as Promise<string | null>,
};

contextBridge.exposeInMainWorld('sthyra', bridge);

// The page's first render is reported once, with the marks src/main.tsx sets (only --smoke listens).
window.addEventListener('DOMContentLoaded', () => {
  const root = document.getElementById('root');
  if (!root) return;
  const report = () => {
    const marks = document.documentElement.dataset;
    ipcRenderer.send('sthyra:rendered', {
      source: marks.guardSource ?? null,
      methods: marks.guardMethods === undefined ? null : Number(marks.guardMethods),
    });
  };
  if (root.childElementCount > 0) return report();
  const observer = new MutationObserver(() => {
    if (root.childElementCount === 0) return;
    observer.disconnect();
    report();
  });
  observer.observe(root, { childList: true });
});
