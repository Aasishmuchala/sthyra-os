// Runs in the default environment: src/test/setup.ts needs a window, so the node docblock cannot be used.
// The preload is compiled with its own config (as `npm run build:electron` does) and run the way a sandboxed preload
// runs: with a `require` that knows only 'electron'.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SthyraBridge } from '../src/guard/bridge';
import { CHANNELS } from './bridge';

const APP = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const BRIDGE_KEYS = ['mode', 'describe', 'invoke', 'onEvent', 'onGuardState', 'pickFile', 'pickFolder'] as const;
type Listed = (typeof BRIDGE_KEYS)[number];
// Fails to typecheck if SthyraBridge gains or loses a key the list does not.
const LIST_IS_EXACT: [Exclude<keyof SthyraBridge, Listed>, Exclude<Listed, keyof SthyraBridge>] extends [never, never] ? true : false = true;

let compiled = '';

beforeAll(() => {
  const out = mkdtempSync(join(tmpdir(), 'sthyra-preload-'));
  try {
    execFileSync(process.execPath, [join(APP, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', join(APP, 'electron', 'tsconfig.preload.json'), '--outDir', out], {
      stdio: 'pipe',
    });
    compiled = readFileSync(join(out, 'electron', 'preload.cjs'), 'utf8');
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}, 60000);

function load(argv: string[]) {
  const exposed: Record<string, unknown> = {};
  const ipcListeners = new Map<string, (event: unknown, payload: unknown) => void>();
  const invokes: unknown[][] = [];
  const sends: unknown[][] = [];
  const pageListeners = new Map<string, () => void>();
  const electron = {
    contextBridge: { exposeInMainWorld: (key: string, value: unknown) => (exposed[key] = value) },
    ipcRenderer: {
      invoke: (...args: unknown[]) => {
        invokes.push(args);
        return Promise.resolve(null);
      },
      on: (channel: string, listener: (event: unknown, payload: unknown) => void) => ipcListeners.set(channel, listener),
      send: (...args: unknown[]) => sends.push(args),
    },
  };
  const sandboxRequire = (name: string) => {
    if (name === 'electron') return electron;
    throw new Error(`A sandboxed preload cannot require ${name}.`);
  };
  const page = { addEventListener: (type: string, listener: () => void) => pageListeners.set(type, listener) };
  const module = { exports: {} };
  new Function('exports', 'require', 'module', 'process', 'window', compiled)(module.exports, sandboxRequire, module, { argv }, page);
  return { exposed, ipcListeners, invokes, sends, pageListeners, bridge: exposed.sthyra as SthyraBridge };
}

describe('the preload', () => {
  it('exposes exactly SthyraBridge as window.sthyra, and nothing else', () => {
    expect(LIST_IS_EXACT).toBe(true);
    const { exposed, bridge } = load(['electron', '--sthyra-mode=stand-in']);
    expect(Object.keys(exposed)).toEqual(['sthyra']);
    expect(Object.keys(bridge).sort()).toEqual([...BRIDGE_KEYS].sort());
  });

  it('takes the mode from the argument main.ts adds, and falls back to sample', () => {
    expect(load(['electron', '--sthyra-mode=stand-in']).bridge.mode).toBe('stand-in');
    expect(load(['electron', '--sthyra-mode=carrier']).bridge.mode).toBe('carrier');
    expect(load(['electron']).bridge.mode).toBe('sample');
    expect(load(['electron', '--sthyra-mode=max']).bridge.mode).toBe('sample');
  });

  it('calls the main process on the channels bridge.ts handles', async () => {
    const { bridge, invokes } = load(['electron', '--sthyra-mode=stand-in']);
    await bridge.describe();
    await bridge.invoke('projects.list', []);
    await bridge.pickFile({ title: 'Choose the scene', filters: [{ name: 'Scenes', extensions: ['max'] }] });
    await bridge.pickFolder({ title: 'Choose the folder' });
    expect(invokes).toEqual([
      [CHANNELS.describe],
      [CHANNELS.invoke, 'projects.list', []],
      [CHANNELS.pickFile, { title: 'Choose the scene', filters: [{ name: 'Scenes', extensions: ['max'] }] }],
      [CHANNELS.pickFolder, { title: 'Choose the folder' }],
    ]);
  });

  it('hands the page only the payload of an event, until it stops listening', () => {
    const { bridge, ipcListeners } = load(['electron', '--sthyra-mode=stand-in']);
    expect([...ipcListeners.keys()].sort()).toEqual([CHANNELS.event, CHANNELS.guardState].sort());
    const events: unknown[][] = [];
    const states: unknown[][] = [];
    const stop = bridge.onEvent((...args) => events.push(args));
    bridge.onGuardState((...args) => states.push(args));
    const ipcEvent = { sender: 'the IPC event object' };
    ipcListeners.get(CHANNELS.event)!(ipcEvent, { topic: 'changes', projectId: 'veranza' });
    ipcListeners.get(CHANNELS.guardState)!(ipcEvent, 'restarting');
    stop();
    ipcListeners.get(CHANNELS.event)!(ipcEvent, { topic: 'history', projectId: 'veranza' });
    expect(events).toEqual([[{ topic: 'changes', projectId: 'veranza' }]]);
    expect(states).toEqual([['restarting']]);
  });

  it('tells a page that subscribes late the Guard state as it is now; events are never replayed', async () => {
    const { bridge, ipcListeners } = load(['electron', '--sthyra-mode=stand-in']);
    ipcListeners.get(CHANNELS.guardState)!({}, 'starting');
    ipcListeners.get(CHANNELS.guardState)!({}, 'ready');
    ipcListeners.get(CHANNELS.event)!({}, { topic: 'changes', projectId: 'veranza' });
    const states: unknown[] = [];
    const events: unknown[] = [];
    bridge.onGuardState((state) => states.push(state));
    bridge.onEvent((event) => events.push(event));
    await Promise.resolve();
    expect(states).toEqual(['ready']);
    expect(events).toEqual([]);
    const stop = bridge.onGuardState((state) => states.push(`late ${state}`));
    stop();
    await Promise.resolve();
    expect(states).toEqual(['ready']);
  });

  it('reports the first render of #root once, with the marks main.tsx sets', async () => {
    const root = document.createElement('div');
    root.id = 'root';
    document.body.append(root);
    try {
      const { pageListeners, sends } = load(['electron', '--sthyra-mode=stand-in']);
      pageListeners.get('DOMContentLoaded')!();
      expect(sends).toEqual([]);
      document.documentElement.dataset.guardSource = 'stand-in';
      document.documentElement.dataset.guardMethods = '186';
      root.append(document.createElement('main'));
      root.append(document.createElement('aside'));
      await new Promise((done) => setTimeout(done, 0));
      expect(sends).toEqual([[CHANNELS.rendered, { source: 'stand-in', methods: 186 }]]);
    } finally {
      root.remove();
      delete document.documentElement.dataset.guardSource;
      delete document.documentElement.dataset.guardMethods;
    }
  });
});
