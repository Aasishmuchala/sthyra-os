// Runs in the default environment: src/test/setup.ts needs a window, so the node docblock cannot be used. The code
// under test gets a fake ipcMain, window and wire transport.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WireTransport, WireTransportOptions } from '../shared/guardWire';
import type { GuardDescription, WireReply } from '../src/guard/bridge';
import type { GuardEvent } from '../src/guard/types';
import {
  CHANNELS,
  createBridge,
  readAppInternalMethods,
  senderIsWindow,
  windowMayCall,
  type BridgeOptions,
  type FileDialogOptions,
  type SenderEvent,
} from './bridge';

const DESCRIPTION: GuardDescription = {
  source: 'stand-in',
  demo: true,
  clock: { fixedAt: null, offsetMs: 0 },
  methods: ['projects.list', 'decisions.approve', 'demo.setMaxRunning', 'tools.submit', 'tools.checkDecision', 'ai.openTurn', 'conversation.appendMessage', 'conversation.get'],
};

const PAGE = 'sthyra-app://bundle/';

function fakeWindow() {
  const mainFrame = { processId: 4, routingId: 1, url: `${PAGE}index.html` };
  const contents = { mainFrame };
  return {
    contents,
    own: { sender: contents, senderFrame: mainFrame } as SenderEvent,
    subframe: { sender: contents, senderFrame: { processId: 4, routingId: 7, url: `${PAGE}index.html` } } as SenderEvent,
    otherWindow: { sender: { mainFrame }, senderFrame: mainFrame } as SenderEvent,
    otherPage: { sender: contents, senderFrame: { ...mainFrame, url: 'https://studio.example/' } } as SenderEvent,
  };
}

function setup(overrides: Partial<BridgeOptions> = {}) {
  const handlers = new Map<string, (event: SenderEvent, ...args: unknown[]) => unknown>();
  const ipc = {
    handle: (channel: string, listener: (event: SenderEvent, ...args: unknown[]) => unknown) => handlers.set(channel, listener),
    removeHandler: (channel: string) => handlers.delete(channel),
  };
  const win = fakeWindow();
  const sent: [string, unknown][] = [];
  const invoked: [string, unknown[]][] = [];
  const transports: WireTransportOptions[] = [];
  const listeners = new Set<(event: GuardEvent) => void>();
  const dialogs: FileDialogOptions[] = [];
  const createTransport = (options: WireTransportOptions): WireTransport => {
    transports.push(options);
    return {
      describe: async () => DESCRIPTION,
      invoke: async (method, args): Promise<WireReply> => {
        invoked.push([method, args]);
        return { ok: true, value: { method } };
      },
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
  };
  const bridge = createBridge({
    mode: 'stand-in',
    ipc,
    isTrustedSender: (event) => senderIsWindow(event, win.contents, PAGE),
    guard: { ready: async () => ({ baseUrl: 'http://127.0.0.1:5001', secret: 'app-secret-value' }) },
    appInternalMethods: new Set(['ai.openTurn', 'conversation.appendMessage']),
    send: (channel, payload) => sent.push([channel, payload]),
    showOpenDialog: async (options) => {
      dialogs.push(options);
      return { canceled: false, filePaths: ['/Volumes/Projects/veranza/scene.max'] };
    },
    createTransport,
    ...overrides,
  });
  const call = (channel: string, event: SenderEvent, ...args: unknown[]) => Promise.resolve(handlers.get(channel)!(event, ...args));
  return { bridge, handlers, win, sent, invoked, transports, listeners, dialogs, call };
}

describe('the window bridge', () => {
  it('describes only what the window may call: no tools.*, no app-internal method', async () => {
    const { win, call, transports } = setup();
    const description = (await call(CHANNELS.describe, win.own)) as GuardDescription;
    expect(description.methods).toEqual(['projects.list', 'decisions.approve', 'demo.setMaxRunning', 'conversation.get']);
    expect(description.source).toBe('stand-in');
    expect(transports).toEqual([{ baseUrl: 'http://127.0.0.1:5001', headers: { authorization: 'Bearer app-secret-value' } }]);
  });

  it('forwards a listed method with its arguments', async () => {
    const { win, call, invoked } = setup();
    expect(await call(CHANNELS.invoke, win.own, 'decisions.approve', ['chg-0001', { standingApproval: false }])).toEqual({ ok: true, value: { method: 'decisions.approve' } });
    expect(invoked).toEqual([['decisions.approve', ['chg-0001', { standingApproval: false }]]]);
  });

  it('refuses unknown, tools.* and app-internal methods, even when the Guard lists them', async () => {
    const { win, call, invoked } = setup();
    const refused = { ok: false, error: { code: 'not-found', message: 'The Guard has no such method.' } };
    for (const method of ['projects.delete', 'tools.submit', 'tools.checkDecision', 'ai.openTurn', 'ai.closeTurn', 'conversation.appendMessage', 'projects', '__proto__.x', 42]) {
      expect(await call(CHANNELS.invoke, win.own, method, [])).toEqual(refused);
    }
    expect(invoked).toEqual([]);
    expect(await call(CHANNELS.invoke, win.own, 'projects.list', 'not a list')).toMatchObject({ ok: false, error: { code: 'invalid-input' } });
  });

  it('refuses calls from another frame, another window or another page', async () => {
    const { win, call, invoked, dialogs } = setup();
    for (const event of [win.subframe, win.otherWindow, win.otherPage, { sender: win.contents, senderFrame: null }]) {
      await expect(call(CHANNELS.invoke, event, 'projects.list', [])).rejects.toThrow(/Refused/);
      await expect(call(CHANNELS.describe, event)).rejects.toThrow(/Refused/);
      await expect(call(CHANNELS.pickFile, event, { title: 'Scene' })).rejects.toThrow(/Refused/);
    }
    expect(invoked).toEqual([]);
    expect(dialogs).toEqual([]);
  });

  it('passes the Guard events to the window, from the newest Guard only', async () => {
    const { bridge, sent, listeners, transports } = setup();
    bridge.connect({ baseUrl: 'http://127.0.0.1:5001', secret: 'app-secret-value' });
    expect(listeners.size).toBe(1);
    for (const listener of listeners) listener({ topic: 'changes', projectId: 'veranza' } as GuardEvent);
    expect(sent).toEqual([[CHANNELS.event, { topic: 'changes', projectId: 'veranza' }]]);
    bridge.connect({ baseUrl: 'http://127.0.0.1:5002', secret: 'app-secret-value' });
    expect(transports.map((t) => t.baseUrl)).toEqual(['http://127.0.0.1:5001', 'http://127.0.0.1:5002']);
    expect(listeners.size).toBe(1);
    bridge.reportState('restarting');
    expect(sent.at(-1)).toEqual([CHANNELS.guardState, 'restarting']);
    bridge.dispose();
    expect(listeners.size).toBe(0);
  });

  it('in sample mode has no Guard to describe and forwards nothing', async () => {
    const { win, call, invoked } = setup({ mode: 'sample', guard: null });
    await expect(call(CHANNELS.describe, win.own)).rejects.toThrow('The sample Guard runs inside the window.');
    expect(await call(CHANNELS.invoke, win.own, 'projects.list', [])).toMatchObject({ ok: false, error: { code: 'not-found' } });
    expect(invoked).toEqual([]);
  });

  it('answers with C2’s sentence when the Guard goes away mid-call, and a plain refusal while it is not running', async () => {
    const gone = setup({
      createTransport: () => ({
        describe: async () => DESCRIPTION,
        invoke: async () => {
          throw new TypeError('fetch failed');
        },
        subscribe: () => () => undefined,
      }),
    });
    expect(await gone.call(CHANNELS.invoke, gone.win.own, 'projects.list', [])).toEqual({
      ok: false,
      error: { code: 'invalid-state', message: 'The Guard could not finish this request. Look at Changes and History for what it made.' },
    });
    const down = setup({ guard: { ready: () => Promise.reject(new Error('The Guard did not start in time.')) } });
    expect(await down.call(CHANNELS.invoke, down.win.own, 'projects.list', [])).toMatchObject({ ok: false, error: { code: 'invalid-state' } });
  });

  it('opens the file and folder pickers with cleaned options', async () => {
    const { win, call, dialogs } = setup();
    expect(
      await call(CHANNELS.pickFile, win.own, { title: 'Choose the scene', filters: [{ name: '3ds Max scenes', extensions: ['max', '../x', 7] }, { name: 'bad' }], extra: true }),
    ).toBe('/Volumes/Projects/veranza/scene.max');
    expect(await call(CHANNELS.pickFolder, win.own, { title: 'Choose the Project folder' })).toBe('/Volumes/Projects/veranza/scene.max');
    expect(dialogs).toEqual([
      { title: 'Choose the scene', filters: [{ name: '3ds Max scenes', extensions: ['max'] }], properties: ['openFile'] },
      { title: 'Choose the Project folder', properties: ['openDirectory'] },
    ]);
  });

  it('answers null when the picker is closed', async () => {
    const { win, call } = setup({ showOpenDialog: async () => ({ canceled: true, filePaths: [] }) });
    expect(await call(CHANNELS.pickFolder, win.own, {})).toBeNull();
  });
});

describe('the app-internal list', () => {
  it('is C7’s list plus contract/guard-app-internal.methods.json in either shape', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sthyra-internal-'));
    try {
      expect([...readAppInternalMethods(join(dir, 'missing.json'))].sort()).toEqual(
        ['ai.closeTurn', 'ai.openTurn', 'conversation.appendMessage', 'conversation.sdkSession', 'conversation.setSdkSession'],
      );
      writeFileSync(join(dir, 'a.json'), JSON.stringify({ methods: ['ai.spendNow'] }));
      expect(readAppInternalMethods(join(dir, 'a.json')).has('ai.spendNow')).toBe(true);
      writeFileSync(join(dir, 'b.json'), JSON.stringify(['settings.readKeyForUse']));
      expect(readAppInternalMethods(join(dir, 'b.json')).has('settings.readKeyForUse')).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('windowMayCall needs a description that lists the method', () => {
    expect(windowMayCall('projects.list', null, new Set())).toBe(false);
    expect(windowMayCall('projects.list', DESCRIPTION, new Set())).toBe(true);
    expect(windowMayCall('projects.list', DESCRIPTION, new Set(['projects.list']))).toBe(false);
  });
});
