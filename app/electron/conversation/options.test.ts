import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { coordinatorPrompt, rolePrompt } from './context.js';
import { buildQueryOptions, canUseTool } from './options.js';
import type { QueryFn, RoleSetting, SdkQuery, SessionBriefing, Settings, TurnInput } from './types.js';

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
const ask = (name: string, input: Record<string, unknown> = {}) =>
  canUseTool(name, input, { signal: new AbortController().signal, toolUseID: 'tu-1', requestId: 'rq-1' });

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
      canUseTool,
      permissionMode: 'default',
      model: 'opus',
      systemPrompt: coordinatorPrompt(turn.briefing, role(settings, 'coordinator'), '2026-12-09'),
      verbatimPrompts: true,
      forwardSubagentText: true,
      maxBudgetUsd: 61.6,
      cwd: '/data/conversation',
      env: {
        PATH: '/usr/bin:/bin',
        HOME: '/home/meera',
        ANTHROPIC_BASE_URL: 'http://127.0.0.1:4555/anthropic/turn-1',
        ANTHROPIC_API_KEY: 'proxy-token-1',
        CLAUDE_CONFIG_DIR: '/data/conversation',
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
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

  it("the environment holds no other variable: nothing of the workstation's but PATH and HOME", async () => {
    const { turn, settings } = await fixture();
    const env = buildQueryOptions(turn, settings).env!;
    expect(Object.keys(env).sort()).toEqual(
      [
        'ANTHROPIC_API_KEY',
        'ANTHROPIC_BASE_URL',
        'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC',
        'CLAUDE_CONFIG_DIR',
        'DISABLE_AUTOUPDATER',
        'DISABLE_ERROR_REPORTING',
        'DISABLE_TELEMETRY',
        'HOME',
        'PATH',
      ].sort(),
    );
    expect(env.ANTHROPIC_API_KEY).toBe('proxy-token-1');
    expect(Object.values(env)).not.toContain('from-the-workstation');
  });

  it('on Windows the home folder is USERPROFILE, and HOME is not passed', async () => {
    const { turn, settings } = await fixture();
    const env = buildQueryOptions({ ...turn, host: { ...turn.host, platform: 'win32' } }, settings).env!;
    expect(env.USERPROFILE).toBe('C:\\Profiles\\meera');
    expect(env).not.toHaveProperty('HOME');
  });

  it('a variable the workstation lacks is left out, not passed empty', async () => {
    const { turn, settings } = await fixture({ host: { platform: 'darwin', env: {} } });
    const env = buildQueryOptions(turn, settings).env!;
    expect(env).not.toHaveProperty('PATH');
    expect(env).not.toHaveProperty('HOME');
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

  it('allows handing work to Material or Technical only', async () => {
    expect(await ask('Agent', { description: 'Assign', prompt: 'p', subagent_type: 'material' })).toEqual({ behavior: 'allow' });
    expect(await ask('Agent', { description: 'Check', prompt: 'p', subagent_type: 'technical' })).toEqual({ behavior: 'allow' });
    for (const input of [{ subagent_type: 'general-purpose' }, { subagent_type: 'coordinator' }, {}]) {
      expect((await ask('Agent', input))?.behavior).toBe('deny');
    }
  });

  it('denies every other tool', async () => {
    for (const name of ['Bash', 'Read', 'Write', 'Edit', 'WebFetch', 'WebSearch', 'PowerShell', 'Skill', 'mcp__guard-coordinator__guard_approve', 'mcp__elsewhere__guard_submit']) {
      expect(await ask(name)).toEqual({ behavior: 'deny', message: "Sthyra OS gives each Role only the Guard's two tools." });
    }
  });
});
