import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CAP_REACHED, STOPPED, type ChatPost } from './blocks.js';
import { coordinatorPrompt } from './context.js';
import { createConversationLoop, RESUME_NOT_FOUND, STARTED_AFRESH } from './loop.js';
import { scripted, scriptedQuery, type ScriptStep } from './scriptedQuery.js';
import type { ConversationGuard, RoleSetting, SessionBriefing, Settings } from './types.js';

// The sample Guard follows the bundler's module rules (imports without extensions), which this folder's nodenext
// typecheck does not read, so it is loaded by address and typed here by what the test uses.
interface Sample {
  rules: { briefing(projectId: string): Promise<SessionBriefing> };
  settings: { get(): Promise<Settings> };
}
async function sampleData(): Promise<{ settings: Settings; briefing: SessionBriefing }> {
  const specifier = '../../src/guard/sample/index.ts';
  const { createSampleGuard } = await import(/* @vite-ignore */ specifier);
  const sample: Sample = createSampleGuard({ now: () => new Date('2026-12-09T10:00:00.000Z'), latencyMs: 0 });
  return { settings: await sample.settings.get(), briefing: await sample.rules.briefing('veranza') };
}

const HERE = dirname(fileURLToPath(import.meta.url));
const HOST = { platform: 'darwin', env: { PATH: '/usr/bin:/bin', HOME: '/home/meera' } };
const SUBMIT = 'mcp__guard-coordinator__guard_submit';

/** A Guard that records every call, in order, and answers from the sample's data. */
function fakeGuard(data: { settings: Settings; briefing: SessionBriefing }, options: { headroomCents?: number } = {}) {
  const log: string[] = [];
  const appended: ChatPost[] = [];
  const state = { sdkSession: null as string | null, briefing: data.briefing, turns: 0 };
  const guard: ConversationGuard = {
    ai: {
      openTurn: async (projectId) => {
        state.turns += 1;
        log.push(`ai.openTurn ${projectId}`);
        return {
          turnId: `turn-${state.turns}`,
          roleTokens: { coordinator: 'role-token-coordinator', material: 'role-token-material', technical: 'role-token-technical' },
          mcpUrl: 'http://127.0.0.1:4555/mcp',
          proxyBaseUrl: `http://127.0.0.1:4555/anthropic/turn-${state.turns}`,
          proxyToken: `proxy-token-${state.turns}`,
          headroomCents: options.headroomCents ?? 6160,
        };
      },
      closeTurn: async (turnId) => {
        log.push(`ai.closeTurn ${turnId}`);
        return { costCents: 12 };
      },
    },
    conversation: {
      get: async () => {
        throw new Error('The loop does not read the whole conversation.');
      },
      appendMessage: async (projectId, author, blocks) => {
        log.push('conversation.appendMessage');
        appended.push({ author, blocks });
        return { id: `msg-${appended.length}`, projectId, at: '2026-12-09T10:00:00.000Z', author, blocks };
      },
      sdkSession: async () => {
        log.push('conversation.sdkSession');
        return state.sdkSession;
      },
      setSdkSession: async (_projectId, id) => {
        log.push(`conversation.setSdkSession ${id}`);
        state.sdkSession = id;
      },
    },
    rules: {
      briefing: async (projectId) => {
        log.push(`rules.briefing ${projectId}`);
        return state.briefing;
      },
    },
    settings: {
      get: async () => {
        log.push('settings.get');
        return data.settings;
      },
    },
  };
  return { guard, log, appended, state };
}

const LOOK: ScriptStep[] = [
  scripted.init('sdk-session-1'),
  scripted.text('Here is the selection in the Attached Scene.'),
  scripted.toolUse('tu-1', SUBMIT, { projectId: 'veranza', requestKind: 'typed-action', action: 'selection.read' }),
  scripted.toolResult('tu-1', { status: 'done', level: 'look', rows: [{ label: 'Canopy_Fascia_03', value: 'Bronze_Anodised_Light' }] }),
  scripted.result('sdk-session-1'),
];

let dataDir: string;
let data: { settings: Settings; briefing: SessionBriefing };
const coordinatorOf = (settings: Settings): RoleSetting => settings.roles.find((r) => r.role === 'coordinator')!;

beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'sthyra-loop-'));
  data = await sampleData();
});
afterEach(() => rmSync(dataDir, { recursive: true, force: true }));

function loopWith(fake: ReturnType<typeof fakeGuard>, ...scripts: ScriptStep[][]) {
  const sdk = scriptedQuery(...scripts);
  let at = new Date('2026-12-09T10:00:00.000Z');
  const loop = createConversationLoop({ guard: fake.guard, query: sdk.query, now: () => at, dataDir, host: HOST });
  return { loop, sdk, setNow: (d: Date) => (at = d) };
}

describe('the conversation loop', () => {
  it("a first turn: opens it, writes the person's message, runs the SDK from the briefing, writes the stream, saves the session, closes it", async () => {
    const fake = fakeGuard(data);
    const { loop, sdk } = loopWith(fake, LOOK);
    await loop.send('veranza', { text: '  What is selected in the scene?  ' });

    expect(fake.log).toEqual([
      'ai.openTurn veranza',
      'settings.get',
      'conversation.appendMessage',
      'conversation.sdkSession',
      'rules.briefing veranza',
      'conversation.appendMessage',
      'conversation.appendMessage',
      'conversation.setSdkSession sdk-session-1',
      'ai.closeTurn turn-1',
    ]);
    expect(fake.appended).toEqual([
      { author: { kind: 'person', person: { seatId: 'seat-01', name: 'Meera' } }, blocks: [{ type: 'text', text: 'What is selected in the scene?' }] },
      { author: { kind: 'role', role: 'coordinator' }, blocks: [{ type: 'text', text: 'Here is the selection in the Attached Scene.' }] },
      {
        author: { kind: 'role', role: 'coordinator' },
        blocks: [{ type: 'look-result', title: 'Read the selection', rows: [{ label: 'Canopy_Fascia_03', value: 'Bronze_Anodised_Light' }] }],
      },
    ]);

    expect(sdk.calls).toHaveLength(1);
    const { prompt, options } = sdk.calls[0];
    expect(prompt).toBe('What is selected in the scene?');
    expect(options).not.toHaveProperty('resume');
    expect(options.systemPrompt).toBe(coordinatorPrompt(data.briefing, coordinatorOf(data.settings), '2026-12-09'));
    expect(options.maxBudgetUsd).toBe(61.6);
    expect(options.env).toMatchObject({ ANTHROPIC_API_KEY: 'proxy-token-1', ANTHROPIC_BASE_URL: 'http://127.0.0.1:4555/anthropic/turn-1' });
    expect(options.cwd).toBe(join(dataDir, 'conversation'));
    expect(existsSync(join(dataDir, 'conversation'))).toBe(true);
    expect(existsSync(join(dataDir, 'conversation', 'home'))).toBe(true);
  });

  it("a later turn resumes the session and keeps the session's prompt; a restarted app reads the briefing again", async () => {
    const fake = fakeGuard(data);
    const second: ScriptStep[] = [scripted.text('Done.'), scripted.result('sdk-session-1')];
    const { loop, sdk, setNow } = loopWith(fake, LOOK, second);
    await loop.send('veranza', { text: 'What is selected in the scene?' });
    fake.state.briefing = { ...data.briefing, rules: [...data.briefing.rules, 'A rule confirmed since.'] };
    setNow(new Date('2026-12-10T09:00:00.000Z'));
    await loop.send('veranza', { text: 'And now?' });

    expect(sdk.calls[1].options.resume).toBe('sdk-session-1');
    expect(sdk.calls[1].options.systemPrompt).toBe(sdk.calls[0].options.systemPrompt);
    expect(sdk.calls[1].options.env).toMatchObject({ ANTHROPIC_API_KEY: 'proxy-token-2' });
    expect(fake.log.filter((l) => l.startsWith('rules.briefing'))).toHaveLength(1);
    expect(fake.log.at(-1)).toBe('ai.closeTurn turn-2');

    const restarted = loopWith(fake, second);
    await restarted.loop.send('veranza', { text: 'After a restart.' });
    expect(restarted.sdk.calls[0].options.resume).toBe('sdk-session-1');
    expect(restarted.sdk.calls[0].options.systemPrompt).toContain('- A rule confirmed since.');
    expect(fake.log.filter((l) => l.startsWith('rules.briefing'))).toHaveLength(2);
  });

  it('a stored session that can no longer be resumed is cleared, and the turn starts afresh once, with a notice', async () => {
    const fake = fakeGuard(data);
    fake.state.sdkSession = 'sdk-session-gone';
    const gone: ScriptStep[] = [
      scripted.init('sdk-session-gone'),
      scripted.result('sdk-session-gone', { subtype: 'error_during_execution', startupFailure: RESUME_NOT_FOUND }),
    ];
    const fresh: ScriptStep[] = [scripted.init('sdk-session-2'), scripted.text('Starting again.'), scripted.result('sdk-session-2')];
    const { loop, sdk } = loopWith(fake, gone, fresh);
    await loop.send('veranza', { text: 'What is selected in the scene?' });

    expect(sdk.calls).toHaveLength(2);
    expect(sdk.calls[0].options.resume).toBe('sdk-session-gone');
    expect(sdk.calls[1].options).not.toHaveProperty('resume');
    expect(sdk.calls[1].options.env).toMatchObject({ ANTHROPIC_API_KEY: 'proxy-token-1' });
    expect(fake.log).toEqual([
      'ai.openTurn veranza',
      'settings.get',
      'conversation.appendMessage',
      'conversation.sdkSession',
      'rules.briefing veranza',
      'conversation.setSdkSession null',
      'conversation.appendMessage',
      'rules.briefing veranza',
      'conversation.appendMessage',
      'conversation.setSdkSession sdk-session-2',
      'ai.closeTurn turn-1',
    ]);
    expect(fake.appended.map((p) => p.blocks)).toEqual([
      [{ type: 'text', text: 'What is selected in the scene?' }],
      [{ type: 'notice', tone: 'info', text: STARTED_AFRESH }],
      [{ type: 'text', text: 'Starting again.' }],
    ]);
    expect(fake.state.sdkSession).toBe('sdk-session-2');
  });

  it('a fresh start that fails too is not tried again: the turn says it stopped', async () => {
    const fake = fakeGuard(data);
    fake.state.sdkSession = 'sdk-session-gone';
    const gone: ScriptStep[] = [scripted.result('sdk-session-gone', { subtype: 'error_during_execution', startupFailure: RESUME_NOT_FOUND })];
    const { loop, sdk } = loopWith(fake, gone, gone, LOOK);
    await loop.send('veranza', { text: 'Go.' });
    expect(sdk.calls).toHaveLength(2);
    expect(fake.appended.at(-1)?.blocks).toEqual([{ type: 'notice', tone: 'warning', text: STOPPED }]);
    expect(fake.state.sdkSession).toBeNull();
    expect(fake.log.at(-1)).toBe('ai.closeTurn turn-1');
  });

  it('another startup failure is not a lost session: nothing is cleared and nothing is tried again', async () => {
    const fake = fakeGuard(data);
    fake.state.sdkSession = 'sdk-session-1';
    const { loop, sdk } = loopWith(fake, [scripted.result('sdk-session-1', { subtype: 'error_during_execution', startupFailure: 'cwd_unavailable' })]);
    await loop.send('veranza', { text: 'Go.' });
    expect(sdk.calls).toHaveLength(1);
    expect(fake.log).not.toContain('conversation.setSdkSession null');
    expect(fake.state.sdkSession).toBe('sdk-session-1');
    expect(fake.appended.at(-1)?.blocks).toEqual([{ type: 'notice', tone: 'warning', text: STOPPED }]);
  });

  it('cap reached: a Guard notice, and the turn stops before the SDK is called', async () => {
    const fake = fakeGuard(data, { headroomCents: 0 });
    const { loop, sdk } = loopWith(fake, LOOK);
    await loop.send('veranza', { text: 'Assign the bronze to the canopy.' });

    expect(sdk.calls).toHaveLength(0);
    expect(fake.appended.at(-1)).toEqual({
      author: { kind: 'guard' },
      blocks: [{ type: 'notice', tone: 'warning', text: 'This Project has reached its monthly cap. Raise it in Settings to go on.' }],
    });
    expect(CAP_REACHED).toBe('This Project has reached its monthly cap. Raise it in Settings to go on.');
    expect(fake.log).toEqual(['ai.openTurn veranza', 'settings.get', 'conversation.appendMessage', 'conversation.appendMessage', 'ai.closeTurn turn-1']);
  });

  it('closeTurn is called after an error thrown by the SDK, and the error goes on to the caller', async () => {
    const fake = fakeGuard(data);
    const { loop } = loopWith(fake, [scripted.text('Starting.'), { throws: new Error('The SDK process ended.') }]);
    await expect(loop.send('veranza', { text: 'Go.' })).rejects.toThrow('The SDK process ended.');
    expect(fake.log.filter((l) => l.startsWith('ai.closeTurn'))).toEqual(['ai.closeTurn turn-1']);
    expect(fake.log).not.toContain('conversation.setSdkSession sdk-session-1');
    expect(fake.appended.at(-1)?.blocks).toEqual([{ type: 'notice', tone: 'warning', text: STOPPED }]);
  });

  it('closeTurn is called after an error before the SDK starts', async () => {
    const fake = fakeGuard(data);
    fake.guard.settings.get = async () => {
      throw new Error('The Guard did not answer.');
    };
    const { loop, sdk } = loopWith(fake, LOOK);
    await expect(loop.send('veranza', { text: 'Go.' })).rejects.toThrow('The Guard did not answer.');
    expect(sdk.calls).toHaveLength(0);
    expect(fake.log).toEqual(['ai.openTurn veranza', 'ai.closeTurn turn-1']);
  });

  it('closeTurn is called when calling the SDK throws at once', async () => {
    const fake = fakeGuard(data);
    const { loop } = loopWith(fake);
    await expect(loop.send('veranza', { text: 'Go.' })).rejects.toThrow('The scripted query has no script left for this call.');
    expect(fake.log.at(-1)).toBe('ai.closeTurn turn-1');
  });

  it("closeTurn's own failure never hides the turn's error, and it is tried once", async () => {
    const fake = fakeGuard(data);
    let tries = 0;
    fake.guard.ai.closeTurn = async () => {
      tries += 1;
      throw new Error('closeTurn failed');
    };
    const { loop } = loopWith(fake, [{ throws: new Error('The SDK process ended.') }], LOOK);
    await expect(loop.send('veranza', { text: 'Go.' })).rejects.toThrow('The SDK process ended.');
    expect(tries).toBe(1);
    await expect(loop.send('veranza', { text: 'Again.' })).rejects.toThrow('closeTurn failed');
    expect(tries).toBe(2);
  });

  it('a turn the Guard will not open writes nothing and closes nothing', async () => {
    const fake = fakeGuard(data);
    fake.guard.ai.openTurn = async () => {
      throw new Error('Trifecta Veranza is archived. Bring it back from the archive to work on it.');
    };
    const { loop, sdk } = loopWith(fake, LOOK);
    await expect(loop.send('veranza', { text: 'Go.' })).rejects.toThrow('archived');
    expect(fake.appended).toEqual([]);
    expect(sdk.calls).toHaveLength(0);
    expect(fake.log).toEqual([]);
  });

  it('an empty message is refused before a turn is opened', async () => {
    const fake = fakeGuard(data);
    const { loop } = loopWith(fake, LOOK);
    await expect(loop.send('veranza', { text: '   ' })).rejects.toThrow('A message needs text or an attachment.');
    expect(fake.log).toEqual([]);
  });

  it('attached files are shown in the chat, never passed to the AI, and named in the prompt', async () => {
    const fake = fakeGuard(data);
    const { loop, sdk } = loopWith(fake, [scripted.result('sdk-session-1')]);
    await loop.send('veranza', { text: 'Match this.', attachments: [{ fileName: 'sample-board.jpg', media: null }] });
    expect(fake.appended[0].blocks).toEqual([
      { type: 'attachment', fileName: 'sample-board.jpg', media: null, withheldFromAi: true },
      { type: 'text', text: 'Match this.' },
    ]);
    expect(sdk.calls[0].prompt).toBe('Match this.\n\nThe artist attached sample-board.jpg. They stay on this workstation and are not shown to you.');
  });

  it('the loop never loads the SDK itself: every reference to the SDK package is a type import', () => {
    const sources = readdirSync(HERE).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));
    expect(sources).toEqual(expect.arrayContaining(['blocks.ts', 'context.ts', 'loop.ts', 'options.ts', 'scriptedQuery.ts', 'types.ts']));
    for (const file of sources) {
      const text = readFileSync(join(HERE, file), 'utf8');
      const imports = [...text.matchAll(/import\s+(type\s+)?[^;]*?from\s+'(@anthropic-ai\/[^']+)'/g)];
      for (const [, typeOnly, from] of imports) expect({ file, from, typeOnly: Boolean(typeOnly) }).toEqual({ file, from, typeOnly: true });
      expect(text).not.toMatch(/import\(\s*'@anthropic-ai/);
    }
  });
});
