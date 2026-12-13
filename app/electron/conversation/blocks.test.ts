import { describe, expect, it } from 'vitest';
import { CAP_REACHED, STOPPED, createChatMapper, readOutcome, relayToChat, type ChatPost } from './blocks.js';
import { scripted, scriptedQuery, type ScriptStep } from './scriptedQuery.js';
import type { ChatAuthor, ChatBlock, ConversationGuard, RoleSetting, Settings } from './types.js';

// The sample Guard follows the bundler's module rules (imports without extensions), which this folder's nodenext
// typecheck does not read, so it is loaded by address and typed here by what the test uses.
async function sampleRoles(): Promise<RoleSetting[]> {
  const specifier = '../../src/guard/sample/index.ts';
  const { createSampleGuard } = await import(/* @vite-ignore */ specifier);
  const settings: Settings = await createSampleGuard({ now: () => new Date('2026-12-09T10:00:00.000Z'), latencyMs: 0 }).settings.get();
  return settings.roles;
}

const SUBMIT = (role: string) => `mcp__guard-${role}__guard_submit`;
const coordinator: ChatAuthor = { kind: 'role', role: 'coordinator' };
const material: ChatAuthor = { kind: 'role', role: 'material' };
const technical: ChatAuthor = { kind: 'role', role: 'technical' };
const guardAuthor: ChatAuthor = { kind: 'guard' };

async function postsFor(...messages: ScriptStep[]): Promise<ChatPost[]> {
  const mapper = createChatMapper(await sampleRoles());
  return messages.flatMap((m) => ('throws' in m ? [] : mapper.posts(m)));
}

const fromMaterial = { parentToolUseId: 'hand-1', roleType: 'material' };

describe('blocks: the stream as chat posts', () => {
  it('text is written by the Role that wrote it; blank text is dropped', async () => {
    expect(
      await postsFor(
        scripted.text('I will read the selection.'),
        scripted.text('   '),
        scripted.text('Bronze_Anodised_Light is in the Library.', fromMaterial),
      ),
    ).toEqual([
      { author: coordinator, blocks: [{ type: 'text', text: 'I will read the selection.' }] },
      { author: material, blocks: [{ type: 'text', text: 'Bronze_Anodised_Light is in the Library.' }] },
    ]);
  });

  it('text of a hand-over the SDK does not name is given to the Role it was handed to', async () => {
    expect(
      await postsFor(
        scripted.toolUse('hand-2', 'Agent', { description: 'Check files', prompt: 'List missing files', subagent_type: 'technical' }),
        scripted.text('Two textures are missing.', { parentToolUseId: 'hand-2' }),
      ),
    ).toEqual([{ author: technical, blocks: [{ type: 'text', text: 'Two textures are missing.' }] }]);
  });

  it("done: a look-result titled by the Role's call", async () => {
    const rows = [{ label: 'Canopy_Fascia_03', value: 'Bronze_Anodised_Light' }];
    expect(
      await postsFor(
        scripted.toolUse('tu-1', SUBMIT('coordinator'), { action: 'selection.read', requestKind: 'typed-action', projectId: 'veranza' }),
        scripted.toolResult('tu-1', { status: 'done', level: 'look', rows }),
      ),
    ).toEqual([{ author: coordinator, blocks: [{ type: 'look-result', title: 'Read the selection', rows }] }]);
  });

  it('done for an action no Role lists: titled "Result"', async () => {
    expect(
      await postsFor(
        scripted.toolUse('tu-1', SUBMIT('coordinator'), { action: 'scene.something' }),
        scripted.toolResult('tu-1', { status: 'done', level: 'add', rows: [] }),
      ),
    ).toEqual([{ author: coordinator, blocks: [{ type: 'look-result', title: 'Result', rows: [] }] }]);
  });

  it('awaiting-decision: a change card by the Role whose call it was', async () => {
    expect(
      await postsFor(
        scripted.toolUse('tu-2', SUBMIT('material'), { action: 'material.assign', objectIds: ['obj-1'] }, fromMaterial),
        scripted.toolResult('tu-2', { status: 'awaiting-decision', changeId: 'chg-0148' }, fromMaterial),
      ),
    ).toEqual([{ author: material, blocks: [{ type: 'change', changeId: 'chg-0148' }] }]);
  });

  it('applied-under-standing-approval: the notice, then the change card', async () => {
    expect(
      await postsFor(
        scripted.toolUse('tu-3', SUBMIT('material'), { action: 'material.assign' }, fromMaterial),
        scripted.toolResult('tu-3', { status: 'applied-under-standing-approval', changeId: 'chg-0149' }, fromMaterial),
      ),
    ).toEqual([
      {
        author: material,
        blocks: [
          { type: 'notice', tone: 'info', text: 'Applied under your Standing Approval for this session.' },
          { type: 'change', changeId: 'chg-0149' },
        ],
      },
    ]);
  });

  it('quoted: a quote card', async () => {
    expect(
      await postsFor(
        scripted.toolUse('tu-4', SUBMIT('material'), { action: 'matforge.build-from-photo' }, fromMaterial),
        scripted.toolResult('tu-4', { status: 'quoted', quoteId: 'quote-0031', warning: false }, fromMaterial),
      ),
    ).toEqual([{ author: material, blocks: [{ type: 'quote', quoteId: 'quote-0031' }] }]);
  });

  it('refused: the refusal, written by the Guard', async () => {
    const refusal = { code: 'role-ceiling', reason: 'The Coordinator may not ask for material.assign.', objectNames: [] };
    expect(
      await postsFor(
        scripted.toolUse('tu-5', SUBMIT('coordinator'), { action: 'material.assign' }),
        scripted.toolResult('tu-5', { status: 'refused', refusal }),
      ),
    ).toEqual([{ author: guardAuthor, blocks: [{ type: 'refusal', refusal }] }]);
  });

  it('several results in one message: one post each', async () => {
    const mapper = createChatMapper(await sampleRoles());
    mapper.posts(scripted.toolUse('a', SUBMIT('coordinator'), { action: 'scene.summary' }));
    mapper.posts(scripted.toolUse('b', SUBMIT('coordinator'), { action: 'files.list' }));
    const both = scripted.toolResults([
      { toolUseId: 'a', content: { status: 'done', level: 'look', rows: [] } },
      { toolUseId: 'b', content: { status: 'done', level: 'look', rows: [] } },
    ]);
    expect(mapper.posts(both).map((p) => (p.blocks[0] as Extract<ChatBlock, { type: 'look-result' }>).title)).toEqual([
      'Summarise the scene',
      'List the Project files',
    ]);
  });

  it('nothing for a decision check, another tool, a replay, an error answer, or a result that is not an outcome', async () => {
    expect(
      await postsFor(
        scripted.toolUse('c1', 'mcp__guard-coordinator__guard_check_decision', { changeId: 'chg-0148' }),
        scripted.toolResult('c1', { changeId: 'chg-0148', state: 'awaiting-approval' }),
        scripted.toolUse('c2', 'Agent', { description: 'd', prompt: 'p', subagent_type: 'material' }),
        scripted.toolResult('c2', 'Material assigned nothing yet.'),
        scripted.toolUse('c3', SUBMIT('coordinator'), { action: 'selection.read' }),
        scripted.toolResult('c3', { status: 'done', level: 'look', rows: [] }, { replay: true }),
        scripted.toolResult('c3', 'MCP error -32602: Invalid arguments', { isError: true }),
        scripted.toolResult('c3', { status: 'done', level: 'look', rows: [{ label: 1 }] }),
        scripted.toolResult('c3', { status: 'thinking' }),
        scripted.toolResult('unknown', { status: 'awaiting-decision', changeId: 'chg-9' }),
        scripted.errorText('API Error: 429 the cap is reached', 'rate_limit'),
        scripted.init('sdk-session-1'),
      ),
    ).toEqual([]);
  });

  it('readOutcome reads text parts and plain strings; an incomplete outcome is none', () => {
    expect(readOutcome('{"status":"awaiting-decision","changeId":"chg-1"}')).toEqual({ status: 'awaiting-decision', changeId: 'chg-1' });
    expect(readOutcome([{ type: 'image' }, { type: 'text', text: 'not json' }, { type: 'text', text: '{"status":"quoted","quoteId":"q","warning":true}' }])).toEqual({
      status: 'quoted',
      quoteId: 'q',
      warning: true,
    });
    expect(readOutcome([{ type: 'text', text: '{"status":"refused","refusal":{"code":"nda","reason":"r"}}' }])).toBeNull();
    expect(readOutcome(undefined)).toBeNull();
  });
});

// ---------- relayToChat ----------

function fakeGuard() {
  const log: string[] = [];
  const appended: ChatPost[] = [];
  const guard: Pick<ConversationGuard, 'conversation'> = {
    conversation: {
      get: async () => {
        throw new Error('not used');
      },
      appendMessage: async (projectId, author, blocks) => {
        log.push('appendMessage');
        appended.push({ author, blocks });
        return { id: `msg-${appended.length}`, projectId, at: '2026-12-09T10:00:00.000Z', author, blocks };
      },
      sdkSession: async () => null,
      setSdkSession: async (_projectId, id) => {
        log.push(`setSdkSession ${id}`);
      },
    },
  };
  const closeTurn = async () => {
    log.push('closeTurn');
  };
  return { guard, appended, log, closeTurn };
}

async function relay(...steps: ScriptStep[]) {
  const fake = fakeGuard();
  const { query } = scriptedQuery(steps);
  const stream = query({ prompt: 'p', options: {} });
  const run = relayToChat(stream, { projectId: 'veranza', guard: fake.guard, roles: await sampleRoles(), closeTurn: fake.closeTurn });
  return { ...fake, run };
}

describe('blocks: relayToChat', () => {
  it('appends as the stream comes; on the result saves the SDK session; closes the turn when the stream ends', async () => {
    const r = await relay(
      scripted.init('sdk-session-1'),
      scripted.text('Here is the selection.'),
      scripted.toolUse('tu-1', SUBMIT('coordinator'), { action: 'selection.read' }),
      scripted.toolResult('tu-1', { status: 'done', level: 'look', rows: [] }),
      scripted.result('sdk-session-1'),
      scripted.text('after the result'),
    );
    expect(await r.run).toEqual({ sdkSession: 'sdk-session-1' });
    expect(r.log).toEqual(['appendMessage', 'appendMessage', 'setSdkSession sdk-session-1', 'appendMessage', 'closeTurn']);
    expect(r.appended.map((p) => p.blocks[0].type)).toEqual(['text', 'look-result', 'text']);
  });

  it('several results: read to the end, what comes after the first is written, the turn closed once at the end, the error said once', async () => {
    const r = await relay(
      scripted.init('sdk-session-1'),
      scripted.toolUse('hand-1', 'Agent', { description: 'Assign', prompt: 'p', subagent_type: 'material' }),
      scripted.text('Material is on it.'),
      scripted.result('sdk-session-1'),
      scripted.toolUse('tu-2', SUBMIT('material'), { action: 'material.assign' }, fromMaterial),
      scripted.toolResult('tu-2', { status: 'awaiting-decision', changeId: 'chg-0148' }, fromMaterial),
      scripted.result('sdk-session-1'),
      scripted.result('sdk-session-1', { isError: true }),
      scripted.text('One more word.'),
      scripted.result('sdk-session-1', { subtype: 'error_during_execution' }),
    );
    expect(await r.run).toEqual({ sdkSession: 'sdk-session-1' });
    expect(r.log).toEqual(['appendMessage', 'setSdkSession sdk-session-1', 'appendMessage', 'appendMessage', 'appendMessage', 'closeTurn']);
    expect(r.appended).toEqual([
      { author: coordinator, blocks: [{ type: 'text', text: 'Material is on it.' }] },
      { author: material, blocks: [{ type: 'change', changeId: 'chg-0148' }] },
      { author: guardAuthor, blocks: [{ type: 'notice', tone: 'warning', text: STOPPED }] },
      { author: coordinator, blocks: [{ type: 'text', text: 'One more word.' }] },
    ]);
  });

  it('each notice once: the cap reached and the AI stopped, each said by two results', async () => {
    const r = await relay(
      scripted.result('s', { subtype: 'error_max_budget_usd' }),
      scripted.result('s', { subtype: 'error_max_budget_usd' }),
      scripted.result('s', { subtype: 'error_during_execution' }),
      scripted.result('s', { isError: true }),
    );
    await r.run;
    expect(r.appended.map((p) => p.blocks)).toEqual([
      [{ type: 'notice', tone: 'warning', text: CAP_REACHED }],
      [{ type: 'notice', tone: 'warning', text: STOPPED }],
    ]);
    expect(r.log.filter((l) => l === 'closeTurn')).toEqual(['closeTurn']);
    expect(r.log.at(-1)).toBe('closeTurn');
  });

  it('an error result the SDK throws again as the stream ends: said once, the turn closed, nothing thrown', async () => {
    const r = await relay(
      scripted.text('Starting.'),
      scripted.result('sdk-session-1', { isError: true }),
      { throws: new Error('Claude Code returned an error result: API Error: 401') },
    );
    expect(await r.run).toEqual({ sdkSession: 'sdk-session-1' });
    expect(r.appended.map((p) => p.blocks[0])).toEqual([
      { type: 'text', text: 'Starting.' },
      { type: 'notice', tone: 'warning', text: STOPPED },
    ]);
    expect(r.log).toEqual(['appendMessage', 'appendMessage', 'setSdkSession sdk-session-1', 'closeTurn']);
  });

  it('a stream that throws after a result that was no error: the turn closed, the error thrown on, no notice', async () => {
    const r = await relay(scripted.text('Done.'), scripted.result('sdk-session-1'), { throws: new Error('The SDK process ended with code 1.') });
    await expect(r.run).rejects.toThrow('The SDK process ended with code 1.');
    expect(r.appended.map((p) => p.blocks[0].type)).toEqual(['text']);
    expect(r.log).toEqual(['appendMessage', 'setSdkSession sdk-session-1', 'closeTurn']);
  });

  it("the relay's own failure is thrown on, and closing is left to the loop", async () => {
    const failing = fakeGuard();
    failing.guard.conversation.appendMessage = async () => {
      failing.log.push('appendMessage');
      throw new Error('The Guard did not take the post.');
    };
    const { query } = scriptedQuery([scripted.text('Starting.'), scripted.result('sdk-session-1')]);
    const run = relayToChat(query({ prompt: 'p', options: {} }), {
      projectId: 'veranza',
      guard: failing.guard,
      roles: await sampleRoles(),
      closeTurn: failing.closeTurn,
    });
    await expect(run).rejects.toThrow('The Guard did not take the post.');
    // The text's post failed; the notice that the AI stopped was tried once; no session saved, no turn closed.
    expect(failing.log).toEqual(['appendMessage', 'appendMessage']);
  });

  it('a result stopped by the budget says the cap is reached', async () => {
    const r = await relay(scripted.result('sdk-session-1', { subtype: 'error_max_budget_usd' }));
    await r.run;
    expect(r.appended).toEqual([{ author: guardAuthor, blocks: [{ type: 'notice', tone: 'warning', text: CAP_REACHED }] }]);
    expect(r.log).toEqual(['appendMessage', 'setSdkSession sdk-session-1', 'closeTurn']);
  });

  it('a result in error says the AI stopped', async () => {
    for (const result of [scripted.result('s', { subtype: 'error_during_execution' }), scripted.result('s', { isError: true })]) {
      const r = await relay(result);
      await r.run;
      expect(r.appended).toEqual([{ author: guardAuthor, blocks: [{ type: 'notice', tone: 'warning', text: STOPPED }] }]);
    }
  });

  it('a session that failed to start is not saved; the turn is still closed', async () => {
    const r = await relay(scripted.result('sdk-session-x', { subtype: 'error_during_execution', startupFailure: 'config_file_invalid' }));
    expect(await r.run).toEqual({ sdkSession: null });
    expect(r.log).toEqual(['appendMessage', 'closeTurn']);
  });

  it('a stream that ends with no result says the AI stopped, and leaves closing to the loop', async () => {
    const r = await relay(scripted.text('Starting.'));
    expect(await r.run).toEqual({ sdkSession: null });
    expect(r.appended.at(-1)).toEqual({ author: guardAuthor, blocks: [{ type: 'notice', tone: 'warning', text: STOPPED }] });
    expect(r.log).not.toContain('closeTurn');
  });

  it('a stream that throws says the AI stopped, then throws on', async () => {
    const r = await relay(scripted.text('Starting.'), { throws: new Error('The SDK process ended.') });
    await expect(r.run).rejects.toThrow('The SDK process ended.');
    expect(r.appended.map((p) => p.blocks[0])).toEqual([
      { type: 'text', text: 'Starting.' },
      { type: 'notice', tone: 'warning', text: STOPPED },
    ]);
  });
});
