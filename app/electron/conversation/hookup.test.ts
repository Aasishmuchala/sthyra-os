// The conversation loop's hookup to the window (bridge.ts, main.ts): which `conversation.send` goes to the loop in each
// mode, and a carrier turn run end to end through the bridge, the wire adapter (conversationGuard.ts) and the loop, on
// a fake wire and the scripted SDK. Nothing here starts a process or opens a connection.
// Checked by tsconfig.support.json (bundler resolution), not by this folder's nodenext tsconfig: it reaches bridge.ts,
// which reaches shared/ and src/guard/.

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WireTransport } from '../../shared/guardWire';
import type { GuardDescription, WireReply } from '../../src/guard/bridge';
import { createSampleGuard } from '../../src/guard/sample';
import { GuardError, type KeyEntry, type SessionBriefing, type Settings } from '../../src/guard/types';
import { CHANNELS, CONVERSATION_KEY, createBridge, sendGoesToLoop, type BridgeOptions, type ConversationHookup, type SenderEvent } from '../bridge';
import { conversationGuardOver } from '../conversationGuard';
import type { GuardFlag } from '../paths';
import { STOPPED } from './blocks';
import { createConversationLoop } from './loop';
import { scripted, scriptedQuery } from './scriptedQuery';

const APP_INTERNAL = new Set(['ai.closeTurn', 'ai.openTurn', 'conversation.appendMessage', 'conversation.sdkSession', 'conversation.setSdkSession']);
const DESCRIPTION: GuardDescription = {
  source: 'max',
  demo: false,
  clock: { fixedAt: null, offsetMs: 0 },
  methods: ['conversation.send', 'conversation.get', 'settings.get', ...APP_INTERNAL],
};
const EVENT = { sender: {}, senderFrame: {} } as SenderEvent;
const FREE_TEXT = { text: 'What is selected in the scene?' };

async function sampleData(): Promise<{ settings: Settings; briefing: SessionBriefing }> {
  const sample = createSampleGuard({ now: () => new Date('2026-12-09T10:00:00.000Z'), latencyMs: 0 });
  return { settings: await sample.settings.get(), briefing: await sample.rules.briefing('veranza') };
}

function withKey(settings: Settings, present: boolean | null): Settings {
  const keys: KeyEntry[] = settings.keys.filter((k) => k.id !== CONVERSATION_KEY);
  const studioKey = settings.keys.find((k) => k.id === CONVERSATION_KEY)!;
  return { ...settings, keys: present === null ? keys : [...keys, { ...studioKey, present }] };
}

/** A bridge in `mode` over a fake wire that answers from the sample's data and records every call, in order. */
function hookup(mode: GuardFlag, settings: Settings, overrides: Partial<BridgeOptions> = {}, answers: Record<string, (args: unknown[]) => WireReply> = {}) {
  const handlers = new Map<string, (event: SenderEvent, ...args: unknown[]) => unknown>();
  const wire: [string, unknown[]][] = [];
  const made: string[] = [];
  const loopCalls: [string, unknown][] = [];
  const transport: WireTransport = {
    describe: async () => DESCRIPTION,
    invoke: async (method, args) => {
      wire.push([method, args]);
      if (answers[method]) return answers[method](args);
      if (method === 'settings.get') return { ok: true, value: settings };
      return { ok: true, value: { answeredBy: 'guard' } };
    },
    subscribe: () => () => undefined,
  };
  createBridge({
    mode,
    ipc: { handle: (channel, listener) => handlers.set(channel, listener), removeHandler: (channel) => handlers.delete(channel) },
    isTrustedSender: () => true,
    guard: mode === 'sample' ? null : { ready: async () => ({ baseUrl: 'http://127.0.0.1:5001', secret: 'app-secret-value' }) },
    appInternalMethods: APP_INTERNAL,
    send: () => undefined,
    showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
    createTransport: () => transport,
    createConversationLoop: (): ConversationHookup => {
      made.push(mode);
      return {
        send: async (projectId, input) => {
          loopCalls.push([projectId, input]);
        },
      };
    },
    ...overrides,
  });
  const send = (projectId: string, input: unknown) => Promise.resolve(handlers.get(CHANNELS.invoke)!(EVENT, 'conversation.send', [projectId, input])) as Promise<WireReply>;
  return { send, wire, made, loopCalls };
}

let data: { settings: Settings; briefing: SessionBriefing };
beforeEach(async () => {
  data = await sampleData();
});

describe('which conversation.send goes to the loop', () => {
  it('sample: the window keeps its own Guard; the main process answers nothing and makes no loop', async () => {
    const { send, wire, made } = hookup('sample', withKey(data.settings, true));
    expect(await send('veranza', FREE_TEXT)).toEqual({ ok: false, error: { code: 'not-found', message: 'The Guard has no such method.' } });
    expect(wire).toEqual([]);
    expect(made).toEqual([]);
  });

  it("stand-in: the Guard answers, even with the studio key stored (the world's keys are only shown)", async () => {
    const { send, wire, made } = hookup('stand-in', withKey(data.settings, true));
    expect(await send('veranza', FREE_TEXT)).toEqual({ ok: true, value: { answeredBy: 'guard' } });
    expect(wire).toEqual([['conversation.send', ['veranza', FREE_TEXT]]]);
    expect(made).toEqual([]);
  });

  it('carrier with the studio key: free text goes to the loop, and the Guard is only asked for its settings', async () => {
    const { send, wire, made, loopCalls } = hookup('carrier', withKey(data.settings, true));
    expect(await send('veranza', FREE_TEXT)).toEqual({ ok: true });
    expect(await send('veranza', { text: 'And now?', attachments: [{ fileName: 'board.jpg', media: null }] })).toEqual({ ok: true });
    expect(loopCalls).toEqual([
      ['veranza', { text: 'What is selected in the scene?', attachments: [] }],
      ['veranza', { text: 'And now?', attachments: [{ fileName: 'board.jpg', media: null }] }],
    ]);
    expect(wire.map(([method]) => method)).toEqual(['settings.get', 'settings.get']);
    expect(made).toEqual(['carrier']);
  });

  it('carrier without the studio key, stored or listed: the Guard answers', async () => {
    for (const present of [false, null]) {
      const { send, wire, made } = hookup('carrier', withKey(data.settings, present));
      expect(await send('veranza', FREE_TEXT)).toEqual({ ok: true, value: { answeredBy: 'guard' } });
      expect(wire.map(([method]) => method)).toEqual(['settings.get', 'conversation.send']);
      expect(made).toEqual([]);
    }
  });

  it('carrier with the studio key: a scripted request and an empty message still go to the Guard', async () => {
    const { send, wire, loopCalls } = hookup('carrier', withKey(data.settings, true));
    await send('veranza', { text: 'Assign the bronze', suggestionId: 'req-0001' });
    await send('veranza', { text: '   ' });
    expect(loopCalls).toEqual([]);
    expect(wire.filter(([method]) => method === 'conversation.send')).toHaveLength(2);
  });

  it('carrier, when the settings cannot be read: the Guard answers', async () => {
    const { send, wire, loopCalls } = hookup('carrier', withKey(data.settings, true), {}, {
      'settings.get': () => ({ ok: false, error: { code: 'invalid-state', message: 'The Guard is busy.' } }),
    });
    expect(await send('veranza', FREE_TEXT)).toEqual({ ok: true, value: { answeredBy: 'guard' } });
    expect(loopCalls).toEqual([]);
    expect(wire.at(-1)?.[0]).toBe('conversation.send');
  });

  it("the loop's refusal reaches the window in the Guard's words; anything else says the AI stopped", async () => {
    const refused = hookup('carrier', withKey(data.settings, true), {
      createConversationLoop: () => ({
        send: async () => {
          throw new GuardError('invalid-state', 'Trifecta Veranza is archived. Bring it back from the archive to work on it.');
        },
      }),
    });
    expect(await refused.send('veranza', FREE_TEXT)).toEqual({
      ok: false,
      error: { code: 'invalid-state', message: 'Trifecta Veranza is archived. Bring it back from the archive to work on it.' },
    });
    const broken = hookup('carrier', withKey(data.settings, true), {
      createConversationLoop: () => ({
        send: async () => {
          throw new Error('spawn ENOENT /opt/sdk/claude');
        },
      }),
    });
    expect(await broken.send('veranza', FREE_TEXT)).toEqual({ ok: false, error: { code: 'invalid-state', message: STOPPED } });
  });

  it('sendGoesToLoop: carrier, free text, the studio key present', () => {
    const keys = [{ id: CONVERSATION_KEY, present: true }];
    expect(sendGoesToLoop('carrier', FREE_TEXT, keys)).toBe(true);
    expect(sendGoesToLoop('carrier', { ...FREE_TEXT, suggestionId: '' }, keys)).toBe(true);
    expect(sendGoesToLoop('carrier', { ...FREE_TEXT, suggestionId: 'req-0001' }, keys)).toBe(false);
    expect(sendGoesToLoop('stand-in', FREE_TEXT, keys)).toBe(false);
    expect(sendGoesToLoop('sample', FREE_TEXT, keys)).toBe(false);
    expect(sendGoesToLoop('carrier', FREE_TEXT, [{ id: CONVERSATION_KEY, present: false }])).toBe(false);
    expect(sendGoesToLoop('carrier', FREE_TEXT, [{ id: 'key-runway', present: true }])).toBe(false);
    expect(sendGoesToLoop('carrier', FREE_TEXT, null)).toBe(false);
    expect(sendGoesToLoop('carrier', 'text', keys)).toBe(false);
  });
});

describe('a carrier turn through the bridge, the wire adapter and the loop', () => {
  let dataDir: string;
  beforeEach(() => {
    dataDir = mkdtempSync(join(tmpdir(), 'sthyra-hookup-'));
  });
  afterEach(() => rmSync(dataDir, { recursive: true, force: true }));

  it("the loop's Guard calls go over the wire, in order, and the Guard's own conversation.send is never called", async () => {
    const sdk = scriptedQuery([scripted.init('sdk-session-1'), scripted.text('Here is the selection.'), scripted.result('sdk-session-1')]);
    const answers: Record<string, (args: unknown[]) => WireReply> = {
      'ai.openTurn': () => ({
        ok: true,
        value: {
          turnId: 'turn-1',
          roleTokens: { coordinator: 'role-token-coordinator', material: 'role-token-material', technical: 'role-token-technical' },
          mcpUrl: 'http://127.0.0.1:5001/mcp',
          proxyBaseUrl: 'http://127.0.0.1:5001/anthropic/turn-1',
          proxyToken: 'proxy-token-1',
          headroomCents: 6160,
        },
      }),
      'conversation.sdkSession': () => ({ ok: true, value: null }),
      'rules.briefing': () => ({ ok: true, value: data.briefing }),
      'conversation.appendMessage': ([projectId, author, blocks]) => ({ ok: true, value: { id: 'msg-1', projectId, at: '2026-12-09T10:00:00.000Z', author, blocks } }),
      'conversation.setSdkSession': () => ({ ok: true }),
      'ai.closeTurn': () => ({ ok: true, value: { costCents: 3 } }),
    };
    const { send, wire } = hookup(
      'carrier',
      withKey(data.settings, true),
      {
        createConversationLoop: (guard) =>
          createConversationLoop({ guard, query: sdk.query, now: () => new Date('2026-12-09T10:00:00.000Z'), dataDir, host: { platform: 'darwin', env: { PATH: '/usr/bin' } } }),
      },
      answers,
    );
    expect(await send('veranza', FREE_TEXT)).toEqual({ ok: true });

    expect(wire.map(([method]) => method)).toEqual([
      'settings.get',
      'ai.openTurn',
      'settings.get',
      'conversation.appendMessage',
      'conversation.sdkSession',
      'rules.briefing',
      'conversation.appendMessage',
      'conversation.setSdkSession',
      'ai.closeTurn',
    ]);
    expect(wire).toContainEqual(['ai.openTurn', ['veranza']]);
    expect(wire).toContainEqual(['conversation.setSdkSession', ['veranza', 'sdk-session-1']]);
    expect(wire).toContainEqual(['ai.closeTurn', ['turn-1']]);
    expect(wire.filter(([method]) => method === 'conversation.appendMessage').map(([, args]) => args[2])).toEqual([
      [{ type: 'text', text: 'What is selected in the scene?' }],
      [{ type: 'text', text: 'Here is the selection.' }],
    ]);
    expect(sdk.calls[0].options.env).toMatchObject({ ANTHROPIC_API_KEY: 'proxy-token-1', ANTHROPIC_BASE_URL: 'http://127.0.0.1:5001/anthropic/turn-1' });
  });

  it('the wire adapter: a refusal is the GuardError the Guard answered; an absent SDK session is null; null clears it', async () => {
    const calls: [string, unknown[]][] = [];
    const guard = conversationGuardOver(async (method, args) => {
      calls.push([method, args]);
      if (method === 'ai.openTurn') return { ok: false, error: { code: 'cap-exceeded', message: 'This Project has reached its monthly cap.', details: { capCents: 100 } } };
      return { ok: true };
    });
    const refusal = await guard.ai.openTurn('veranza').catch((error: unknown) => error);
    expect(refusal).toBeInstanceOf(GuardError);
    expect(refusal).toMatchObject({ code: 'cap-exceeded', message: 'This Project has reached its monthly cap.', details: { capCents: 100 } });
    expect(await guard.conversation.sdkSession('veranza')).toBeNull();
    await guard.conversation.setSdkSession('veranza', null);
    expect(calls).toEqual([
      ['ai.openTurn', ['veranza']],
      ['conversation.sdkSession', ['veranza']],
      ['conversation.setSdkSession', ['veranza', null]],
    ]);
  });
});
