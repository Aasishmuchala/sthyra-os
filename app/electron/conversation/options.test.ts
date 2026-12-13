import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { coordinatorPrompt, rolePrompt } from './context.js';
import {
  NOT_A_ROLE,
  NOT_HERE,
  NOT_IN_BACKGROUND,
  NOT_ITS_MODEL,
  buildQueryOptions,
  canUseToolFor,
  conversationFolders,
  handOverHook,
  handOverRefusal,
  makeConversationFolders,
  roleModels,
  type RoleModels,
} from './options.js';
import type { CanUseTool, QueryFn, QueryOptions, RoleSetting, SdkQuery, SessionBriefing, Settings, TurnInput } from './types.js';

// The sample Guard follows the bundler's module rules (imports without extensions), which this folder's nodenext
// typecheck does not read, so it is loaded by address and typed here by what the test uses.
interface Sample {
  rules: { briefing(projectId: string): Promise<SessionBriefing> };
  settings: { get(): Promise<Settings> };
}
async function sampleGuard(): Promise<Sample> {
  const specifier = '../../src/guard/sample/index.ts';
  const { createSampleGuard } = await import(/* @vite-ignore */ specifier);
  return createSampleGuard({ now: () => new Date('2026-12-09T10:00:00.000Z'), latencyMs: 0 });
}

// The SDK's built-in tool names, read from its type definitions (not by loading the SDK).
const SDK_TYPES = join(dirname(fileURLToPath(import.meta.url)), '../../node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts');
const BUILTIN = [...readFileSync(SDK_TYPES, 'utf8').match(/BUILTIN_TOOL_NAMES: readonly \[([^\]]+)\]/)![1].matchAll(/'([^']+)'/g)].map((m) => m[1]);

// The real `query` fits the loop's QueryFn: this line does not typecheck otherwise.
const realQueryFits: SdkQuery extends QueryFn ? true : false = true;

async function fixture(overrides: Partial<TurnInput> = {}): Promise<{ turn: TurnInput; settings: Settings }> {
  const guard = await sampleGuard();
  const turn: TurnInput = {
    open: {
      turnId: 'turn-1',
      roleTokens: { coordinator: 'role-token-coordinator', material: 'role-token-material', technical: 'role-token-technical' },
      mcpUrl: 'http://127.0.0.1:4555/mcp',
      proxyBaseUrl: 'http://127.0.0.1:4555/anthropic/turn-1',
      proxyToken: 'proxy-token-1',
      headroomCents: 6160,
    },
    sdkSession: null,
    briefing: await guard.rules.briefing('veranza'),
    today: '2026-12-09',
    dataDir: '/data',
    host: {
      platform: 'darwin',
      env: {
        PATH: '/usr/bin:/bin',
        HOME: '/home/meera',
        USERPROFILE: 'C:\\Profiles\\meera',
        ANTHROPIC_API_KEY: 'from-the-workstation',
        ANTHROPIC_BASE_URL: 'https://elsewhere.example',
        CLAUDE_CODE_USE_BEDROCK: '1',
        AWS_SECRET_ACCESS_KEY: 'x',
        NODE_OPTIONS: '--require /tmp/x.js',
      },
    },
    ...overrides,
  };
  return { turn, settings: await guard.settings.get() };
}

const role = (settings: Settings, id: string): RoleSetting => settings.roles.find((r) => r.role === id)!;
const route = (r: string) => ({
  type: 'http',
  url: `http://127.0.0.1:4555/mcp/role/${r}`,
  headers: { Authorization: `Bearer role-token-${r}` },
  alwaysLoad: true,
});
// The sample Guard's Settings give Material and Technical the sonnet model (checked below).
const MODELS: RoleModels = { material: 'sonnet', technical: 'sonnet' };
const askOf = (decide: CanUseTool) => (name: string, input: Record<string, unknown> = {}) =>
  decide(name, input, { signal: new AbortController().signal, toolUseID: 'tu-1', requestId: 'rq-1' });
const ask = askOf(canUseToolFor(MODELS));

describe('buildQueryOptions', () => {
  it('golden: a first turn on veranza', async () => {
    const { turn, settings } = await fixture();
    expect(realQueryFits).toBe(true);
    expect(buildQueryOptions(turn, settings)).toStrictEqual({
      tools: ['Agent'],
      settingSources: [],
      strictMcpConfig: true,
      mcpServers: { 'guard-coordinator': route('coordinator') },
      mcpServersDelivery: 'initialize',
      agents: {
        material: {
          description: 'Builds and assigns materials, and finds the closest one in the Library.',
          prompt: rolePrompt(turn.briefing, role(settings, 'material'), '2026-12-09'),
          tools: ['mcp__guard-material__guard_submit', 'mcp__guard-material__guard_check_decision'],
          disallowedTools: ['mcp__guard-coordinator', 'mcp__guard-technical'],
          model: 'sonnet',
          mcpServers: [{ 'guard-material': route('material') }],
        },
        technical: {
          description: 'Checks scene health, missing files and the Locked Set, and proposes what to lock.',
          prompt: rolePrompt(turn.briefing, role(settings, 'technical'), '2026-12-09'),
          tools: ['mcp__guard-technical__guard_submit', 'mcp__guard-technical__guard_check_decision'],
          disallowedTools: ['mcp__guard-coordinator', 'mcp__guard-material'],
          model: 'sonnet',
          mcpServers: [{ 'guard-technical': route('technical') }],
        },
      },
      allowedTools: ['mcp__guard-coordinator__guard_submit', 'mcp__guard-coordinator__guard_check_decision', 'Agent'],
      // Made for this turn from its Settings; what they decide is checked below.
      canUseTool: expect.any(Function),
      hooks: { PreToolUse: [{ matcher: 'Agent', hooks: [expect.any(Function)], onFailure: 'block' }] },
      permissionMode: 'default',
      model: 'opus',
      systemPrompt: coordinatorPrompt(turn.briefing, role(settings, 'coordinator'), '2026-12-09'),
      verbatimPrompts: true,
      forwardSubagentText: true,
      maxBudgetUsd: 61.6,
      cwd: '/data/conversation',
      env: {
        PATH: '/usr/bin:/bin',
        HOME: '/data/conversation/home',
        ANTHROPIC_BASE_URL: 'http://127.0.0.1:4555/anthropic/turn-1',
        ANTHROPIC_API_KEY: 'proxy-token-1',
        CLAUDE_CONFIG_DIR: '/data/conversation',
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
        CLAUDE_CODE_STARTUP_FAILURE_RESULTS: '1',
        CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1',
        DISABLE_TELEMETRY: '1',
        DISABLE_ERROR_REPORTING: '1',
        DISABLE_AUTOUPDATER: '1',
      },
    });
  });

  it('no built-in tool but the delegation tool, anywhere', async () => {
    const { turn, settings } = await fixture();
    const options = buildQueryOptions(turn, settings);
    expect(BUILTIN.length).toBeGreaterThan(40);
    expect(BUILTIN).toContain('Agent');
    expect(options.tools).toEqual(['Agent']);
    expect(options.allowedTools!.filter((t) => BUILTIN.includes(t))).toEqual(['Agent']);
    for (const definition of Object.values(options.agents!)) {
      expect(definition.tools!.filter((t) => BUILTIN.includes(t))).toEqual([]);
    }
  });

  it("only the Coordinator's route at the top; each Role it hands work to has only its own route and token", async () => {
    const { turn, settings } = await fixture();
    const options = buildQueryOptions(turn, settings);
    expect(Object.keys(options.mcpServers!)).toEqual(['guard-coordinator']);
    for (const r of ['material', 'technical'] as const) {
      const servers = options.agents![r].mcpServers!;
      expect(servers).toHaveLength(1);
      expect(servers[0]).toEqual({ [`guard-${r}`]: route(r) });
      for (const other of ['coordinator', 'material', 'technical'].filter((o) => o !== r)) {
        expect(JSON.stringify(options.agents![r])).not.toContain(`role-token-${other}`);
      }
    }
    expect(JSON.stringify(options.mcpServers)).not.toContain('role-token-material');
    expect(JSON.stringify(options.mcpServers)).not.toContain('role-token-technical');
  });

  it("the environment holds no other variable: nothing of the workstation's but PATH, and a home folder of the SDK's own", async () => {
    const { turn, settings } = await fixture();
    const env = buildQueryOptions(turn, settings).env!;
    expect(Object.keys(env).sort()).toEqual(
      [
        'ANTHROPIC_API_KEY',
        'ANTHROPIC_BASE_URL',
        'CLAUDE_CODE_DISABLE_BACKGROUND_TASKS',
        'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC',
        'CLAUDE_CODE_STARTUP_FAILURE_RESULTS',
        'CLAUDE_CONFIG_DIR',
        'DISABLE_AUTOUPDATER',
        'DISABLE_ERROR_REPORTING',
        'DISABLE_TELEMETRY',
        'HOME',
        'PATH',
      ].sort(),
    );
    expect(env.ANTHROPIC_API_KEY).toBe('proxy-token-1');
    expect(env.CLAUDE_CODE_DISABLE_BACKGROUND_TASKS).toBe('1');
    // The home folder is inside the Guard's data folder, never the person's.
    expect(env.HOME).toBe(join('/data', 'conversation', 'home'));
    for (const theirs of ['from-the-workstation', '/home/meera', 'C:\\Profiles\\meera']) expect(Object.values(env)).not.toContain(theirs);
  });

  it("on Windows the home folders are USERPROFILE, LOCALAPPDATA and APPDATA, all the SDK's own; HOME is not passed", async () => {
    const { turn, settings } = await fixture();
    const env = buildQueryOptions({ ...turn, host: { ...turn.host, platform: 'win32' } }, settings).env!;
    const home = join('/data', 'conversation', 'home');
    expect(env.USERPROFILE).toBe(home);
    expect(env.LOCALAPPDATA).toBe(join(home, 'AppData', 'Local'));
    expect(env.APPDATA).toBe(join(home, 'AppData', 'Roaming'));
    expect(env).not.toHaveProperty('HOME');
    expect(env.CLAUDE_CODE_DISABLE_BACKGROUND_TASKS).toBe('1');
    expect(Object.keys(env)).toHaveLength(13);
    for (const theirs of ['/home/meera', 'C:\\Profiles\\meera']) expect(Object.values(env)).not.toContain(theirs);
  });

  it('a variable the workstation lacks is left out, not passed empty; the home folder is always the SDK\'s own', async () => {
    const { turn, settings } = await fixture({ host: { platform: 'darwin', env: {} } });
    const env = buildQueryOptions(turn, settings).env!;
    expect(env).not.toHaveProperty('PATH');
    expect(env.HOME).toBe(join('/data', 'conversation', 'home'));
  });

  it('the folders the SDK process is pointed at are listed, and made where missing', async () => {
    expect(conversationFolders('/data', 'darwin')).toEqual(['/data/conversation', '/data/conversation/home']);
    expect(conversationFolders('/data', 'win32')).toEqual([
      '/data/conversation',
      '/data/conversation/home',
      '/data/conversation/home/AppData/Local',
      '/data/conversation/home/AppData/Roaming',
    ]);
    const dataDir = mkdtempSync(join(tmpdir(), 'sthyra-options-'));
    try {
      await makeConversationFolders(dataDir, 'win32');
      await makeConversationFolders(dataDir, 'win32');
      for (const folder of conversationFolders(dataDir, 'win32')) expect(statSync(folder).isDirectory()).toBe(true);
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  });

  it('a later turn resumes the SDK session the Guard holds', async () => {
    const { turn, settings } = await fixture({ sdkSession: 'sdk-session-7' });
    expect(buildQueryOptions(turn, settings).resume).toBe('sdk-session-7');
  });

  it("each Role's model is its setting; a trailing slash on the MCP address is ignored", async () => {
    const { turn, settings } = await fixture();
    const changed: Settings = {
      ...settings,
      roles: settings.roles.map((r) => (r.role === 'material' ? { ...r, model: 'fable' } : r.role === 'coordinator' ? { ...r, model: 'sonnet' } : r)),
    };
    const options = buildQueryOptions({ ...turn, open: { ...turn.open, mcpUrl: 'http://127.0.0.1:4555/mcp/' } }, changed);
    expect(options.model).toBe('sonnet');
    expect(options.agents!.material.model).toBe('fable');
    expect(options.agents!.technical.model).toBe('sonnet');
    expect((options.mcpServers!['guard-coordinator'] as { url: string }).url).toBe('http://127.0.0.1:4555/mcp/role/coordinator');
  });

  it("the turn's hook and canUseTool hold each Role to the model its Settings give it", async () => {
    const { turn, settings } = await fixture();
    expect(roleModels(settings)).toEqual(MODELS);
    const changed: Settings = { ...settings, roles: settings.roles.map((r) => (r.role === 'material' ? { ...r, model: 'fable' } : r)) };
    expect(roleModels(changed)).toEqual({ material: 'fable', technical: 'sonnet' });
    const options = buildQueryOptions(turn, changed);
    const hook = options.hooks!.PreToolUse![0].hooks[0];
    const handTo = (toolInput: unknown) => hook(hookInput(toolInput), 'tu-1', { signal: new AbortController().signal });
    const askTurn = askOf(options.canUseTool!);
    expect(await handTo({ description: 'd', prompt: 'p', subagent_type: 'material', model: 'fable' })).toEqual({});
    expect(await handTo({ description: 'd', prompt: 'p', subagent_type: 'technical', model: 'sonnet' })).toEqual({});
    expect(await handTo({ description: 'd', prompt: 'p', subagent_type: 'material', model: 'sonnet' })).toEqual(refusedWith(NOT_ITS_MODEL));
    expect(await handTo({ description: 'd', prompt: 'p', subagent_type: 'technical', model: 'fable' })).toEqual(refusedWith(NOT_ITS_MODEL));
    expect(await handTo({ description: 'd', prompt: 'p', subagent_type: 'technical', run_in_background: true })).toEqual(refusedWith(NOT_IN_BACKGROUND));
    expect(await askTurn('Agent', { description: 'd', prompt: 'p', subagent_type: 'material', model: 'fable' })).toEqual({ behavior: 'allow' });
    expect(await askTurn('Agent', { description: 'd', prompt: 'p', subagent_type: 'material', model: 'opus' })).toEqual({ behavior: 'deny', message: NOT_ITS_MODEL });
    expect(await askTurn('Agent', { description: 'd', prompt: 'p', subagent_type: 'technical', run_in_background: true })).toEqual({
      behavior: 'deny',
      message: NOT_IN_BACKGROUND,
    });
    expect(await askTurn('mcp__guard-material__guard_submit')).toEqual({ behavior: 'allow' });
    expect(await askTurn('Bash')).toEqual({ behavior: 'deny', message: "Sthyra OS gives each Role only the Guard's two tools." });
  });

  it('a missing Role setting stops the turn before anything starts', async () => {
    const { turn, settings } = await fixture();
    expect(() => buildQueryOptions(turn, { ...settings, roles: settings.roles.filter((r) => r.role !== 'technical') })).toThrow(
      'The Guard sent no settings for the technical Role.',
    );
  });
});

describe('canUseTool', () => {
  it("allows each Role's two Guard tools", async () => {
    for (const r of ['coordinator', 'material', 'technical']) {
      for (const t of ['guard_submit', 'guard_check_decision']) {
        expect(await ask(`mcp__guard-${r}__${t}`)).toEqual({ behavior: 'allow' });
      }
    }
  });

  it('allows handing work to Material or Technical only, on this workstation (the hook\'s rule, as a second line)', async () => {
    expect(await ask('Agent', { description: 'Assign', prompt: 'p', subagent_type: 'material' })).toEqual({ behavior: 'allow' });
    expect(await ask('Agent', { description: 'Check', prompt: 'p', subagent_type: 'technical' })).toEqual({ behavior: 'allow' });
    for (const input of [{ subagent_type: 'general-purpose' }, { subagent_type: 'coordinator' }, { subagent_type: 'fork' }, {}]) {
      expect(await ask('Agent', input)).toEqual({ behavior: 'deny', message: NOT_A_ROLE });
    }
    expect(await ask('Agent', { subagent_type: 'material', isolation: 'remote' })).toEqual({ behavior: 'deny', message: NOT_HERE });
    expect(await ask('Agent', { subagent_type: 'material', model: 'sonnet' })).toEqual({ behavior: 'allow' });
    expect(await ask('Agent', { subagent_type: 'material', model: 'opus' })).toEqual({ behavior: 'deny', message: NOT_ITS_MODEL });
    expect(await ask('Agent', { subagent_type: 'technical', run_in_background: true })).toEqual({ behavior: 'deny', message: NOT_IN_BACKGROUND });
    expect(await ask('Agent', { subagent_type: 'technical', run_in_background: false })).toEqual({ behavior: 'allow' });
  });

  it('denies every other tool', async () => {
    for (const name of ['Bash', 'Read', 'Write', 'Edit', 'WebFetch', 'WebSearch', 'PowerShell', 'Skill', 'mcp__guard-coordinator__guard_approve', 'mcp__elsewhere__guard_submit']) {
      expect(await ask(name)).toEqual({ behavior: 'deny', message: "Sthyra OS gives each Role only the Guard's two tools." });
    }
  });
});

// ---------- the hook before every hand-over ----------

// The SDK's hook input, read from its options as options.ts reads its hook types.
type HookInput = Parameters<NonNullable<NonNullable<QueryOptions['hooks']>['PreToolUse']>[number]['hooks'][number]>[0];
function hookInput(toolInput: unknown): HookInput {
  return { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_input: toolInput, tool_use_id: 'tu-1', session_id: 's', transcript_path: '/t', cwd: '/data/conversation' };
}
const hand = (toolInput: unknown) => handOverHook(MODELS)(hookInput(toolInput), 'tu-1', { signal: new AbortController().signal });
const refusedWith = (reason: string) => ({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } });

describe('handOverHook', () => {
  it('lets a hand-over to Material or Technical go, with no decision of its own (the permission rules follow)', async () => {
    for (const to of ['material', 'technical']) {
      expect(await hand({ description: 'd', prompt: 'p', subagent_type: to })).toEqual({});
      expect(await hand({ description: 'd', prompt: 'p', subagent_type: to, run_in_background: false })).toEqual({});
      expect(handOverRefusal({ subagent_type: to })).toBeNull();
    }
  });

  it("refuses every other type: the SDK's own helpers, a fork, the Coordinator, an unknown one, a missing one", async () => {
    const others: unknown[] = ['general-purpose', 'Explore', 'Plan', 'claude', 'statusline-setup', 'fork', 'coordinator', 'Material', 'material ', 'somebody-else', '', 7, null, ['material']];
    for (const to of others) {
      expect(await hand({ description: 'd', prompt: 'p', subagent_type: to })).toEqual(refusedWith(NOT_A_ROLE));
    }
    expect(await hand({ description: 'd', prompt: 'p' })).toEqual(refusedWith(NOT_A_ROLE));
    for (const input of [null, 'material', ['material'], undefined]) expect(await hand(input)).toEqual(refusedWith(NOT_A_ROLE));
  });

  it('refuses any isolation, even on a hand-over to Material or Technical', async () => {
    for (const to of ['material', 'technical', 'general-purpose']) {
      for (const isolation of ['worktree', 'remote', 'elsewhere', '', null, false]) {
        expect(await hand({ description: 'd', prompt: 'p', subagent_type: to, isolation })).toEqual(refusedWith(NOT_HERE));
      }
    }
  });

  it("refuses a model other than the Role's own setting; none, or its own, may go", async () => {
    for (const to of ['material', 'technical']) {
      expect(await hand({ description: 'd', prompt: 'p', subagent_type: to, model: 'sonnet' })).toEqual({});
      for (const model of ['opus', 'fable', 'haiku', 'Sonnet', 'sonnet ', 'claude-sonnet-5-5', 'inherit', '', null, 7, false, ['sonnet']]) {
        expect(await hand({ description: 'd', prompt: 'p', subagent_type: to, model })).toEqual(refusedWith(NOT_ITS_MODEL));
      }
    }
    // Where no setting is known for the Role, any model named is refused; none is fine.
    expect(handOverRefusal({ subagent_type: 'material', model: 'sonnet' })).toBe(NOT_ITS_MODEL);
    expect(handOverRefusal({ subagent_type: 'material', model: 'sonnet' }, { technical: 'sonnet' })).toBe(NOT_ITS_MODEL);
    expect(handOverRefusal({ subagent_type: 'material' }, {})).toBeNull();
    expect(handOverRefusal({ subagent_type: 'material', model: 'fable' }, { material: 'fable' })).toBeNull();
  });

  it('refuses a background run; false, or nothing, may go', async () => {
    for (const to of ['material', 'technical']) {
      expect(await hand({ description: 'd', prompt: 'p', subagent_type: to, run_in_background: true })).toEqual(refusedWith(NOT_IN_BACKGROUND));
      for (const value of ['true', 'false', 1, 0, null, {}]) {
        expect(await hand({ description: 'd', prompt: 'p', subagent_type: to, run_in_background: value })).toEqual(refusedWith(NOT_IN_BACKGROUND));
      }
      expect(await hand({ description: 'd', prompt: 'p', subagent_type: to, run_in_background: false, model: 'sonnet' })).toEqual({});
    }
  });

  it('keeps the allow-list and the isolation refusal first, whatever model or background is asked for', async () => {
    expect(await hand({ description: 'd', prompt: 'p', subagent_type: 'general-purpose', model: 'sonnet' })).toEqual(refusedWith(NOT_A_ROLE));
    expect(await hand({ description: 'd', prompt: 'p', subagent_type: 'fork', run_in_background: false })).toEqual(refusedWith(NOT_A_ROLE));
    expect(await hand({ description: 'd', prompt: 'p', subagent_type: 'material', model: 'opus', isolation: 'remote' })).toEqual(refusedWith(NOT_HERE));
    expect(await hand({ description: 'd', prompt: 'p', subagent_type: 'technical', run_in_background: true, isolation: 'worktree' })).toEqual(refusedWith(NOT_HERE));
  });

  it('refuses whatever is not a call about to be made (it is never asked for one, so it says no)', async () => {
    const other = await handOverHook(MODELS)(
      { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_input: { subagent_type: 'material' }, tool_response: {}, tool_use_id: 'tu-1', session_id: 's', transcript_path: '/t', cwd: '/c' },
      'tu-1',
      { signal: new AbortController().signal },
    );
    expect(other).toEqual(refusedWith(NOT_A_ROLE));
  });

  it('the refusals use no banned word', () => {
    for (const text of [NOT_A_ROLE, NOT_HERE, NOT_ITS_MODEL, NOT_IN_BACKGROUND]) expect(text).not.toMatch(/\bagents?\b|\busers?\b|\bplugins?\b|\bbots?\b/i);
  });
});

// T29 review, minor 1: a hand-over to a Role could name its own model (and a background run), so the Coordinator
// could run the Material or Technical Role on a model other than the one set for it in Settings.
describe('hand-over options the Role setting does not allow', () => {
  it('refuses a model chosen by the Coordinator', () => {
    expect(handOverRefusal({ subagent_type: 'material', description: 'd', prompt: 'p', model: 'opus' })).not.toBeNull();
    expect(handOverRefusal({ subagent_type: 'material', description: 'd', prompt: 'p', model: 'opus' }, MODELS)).toBe(NOT_ITS_MODEL);
  });
  it('refuses a background run', () => {
    expect(handOverRefusal({ subagent_type: 'technical', description: 'd', prompt: 'p', run_in_background: true })).not.toBeNull();
    expect(handOverRefusal({ subagent_type: 'technical', description: 'd', prompt: 'p', run_in_background: true }, MODELS)).toBe(NOT_IN_BACKGROUND);
  });
});
