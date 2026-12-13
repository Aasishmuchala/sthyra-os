// One turn's SDK options, built by a pure function. They decide what the AI can reach: no built-in tool except the
// SDK's delegation tool, which hands work only to Material or Technical, on this workstation, in the foreground, on
// the model Settings gives each; no settings files; no MCP server except each Role's own Guard route with that Role's
// token; and an environment of eleven names (thirteen on Windows) with a home folder of the SDK's own. The Guard
// checks each Role's token on every call (C7); these options are the first of the two checks of architecture 7.

import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { coordinatorPrompt, rolePrompt } from './context.js';
import type {
  BuiltinToolName,
  CanUseTool,
  DelegationInput,
  LoopRoleId,
  McpHttpServerConfig,
  QueryOptions,
  RoleDefinition,
  RoleSetting,
  Settings,
  TurnInput,
  WorkingRoleId,
} from './types.js';

export const LOOP_ROLES: readonly LoopRoleId[] = ['coordinator', 'material', 'technical'];
export const WORKING_ROLES: readonly WorkingRoleId[] = ['material', 'technical'];

/** The Guard's two MCP tools (C7). */
export const GUARD_TOOLS = ['guard_submit', 'guard_check_decision'] as const;
export type GuardToolName = (typeof GUARD_TOOLS)[number];

/** The SDK's tool for handing work to a Role defined in these options (sdk.d.ts BUILTIN_TOOL_NAMES; its input is AgentInput in sdk-tools.d.ts). */
export const DELEGATION_TOOL = 'Agent' satisfies BuiltinToolName; // conventions: allow agent the SDK's tool name

export const serverName = (role: LoopRoleId): string => `guard-${role}`;

/** A tool's name as the SDK spells MCP tools: `mcp__<server>__<tool>`. */
export const toolName = (role: LoopRoleId, tool: GuardToolName): string => `mcp__${serverName(role)}__${tool}`;

export const roleTools = (role: LoopRoleId): string[] => GUARD_TOOLS.map((tool) => toolName(role, tool));

/** `<data>/conversation`: the SDK's own files and its working folder, never the person's own folders (C8). */
export const conversationDir = (dataDir: string): string => join(dataDir, 'conversation');

/** `<data>/conversation/home`: the SDK process's home folder, so what it keeps under one (its caches) stays there too (C8). */
export const conversationHome = (dataDir: string): string => join(conversationDir(dataDir), 'home');

/** The folders the SDK process is pointed at, each made before it starts: its working folder and its home folders. */
export function conversationFolders(dataDir: string, platform: string): string[] {
  const home = conversationHome(dataDir);
  const windows = platform === 'win32' ? [join(home, 'AppData', 'Local'), join(home, 'AppData', 'Roaming')] : [];
  return [conversationDir(dataDir), home, ...windows];
}

/** Makes the folders of `conversationFolders`, where they are missing. */
export async function makeConversationFolders(dataDir: string, platform: string): Promise<void> {
  for (const folder of conversationFolders(dataDir, platform)) await mkdir(folder, { recursive: true });
}

/** A Role's MCP route, `<mcpUrl>/role/<roleId>`, with that Role's token and nothing else. */
export function roleRoute(turn: TurnInput, role: LoopRoleId): McpHttpServerConfig {
  return {
    type: 'http',
    url: `${turn.open.mcpUrl.replace(/\/+$/, '')}/role/${role}`,
    headers: { Authorization: `Bearer ${turn.open.roleTokens[role]}` },
    // Never deferred behind tool search (a built-in tool the AI does not have); the turn waits until the route answers.
    alwaysLoad: true,
  };
}

/** The SDK process's home folders: its own, inside the Guard's data folder, never the person's (C8). */
function homeEnv(turn: TurnInput): Record<string, string> {
  const [, home, local, roaming] = conversationFolders(turn.dataDir, turn.host.platform);
  if (turn.host.platform !== 'win32') return { HOME: home };
  // [win] 11, C8: prove the SDK's process starts on Windows with PATH and these three folders only (SystemRoot and TEMP may be needed).
  return { USERPROFILE: home, LOCALAPPDATA: local, APPDATA: roaming };
}

/** The SDK process's whole environment. Nothing of the workstation's passes but PATH. */
export function sdkEnv(turn: TurnInput): Record<string, string> {
  const { PATH } = turn.host.env;
  return {
    ...(PATH ? { PATH } : {}),
    ...homeEnv(turn),
    ANTHROPIC_BASE_URL: turn.open.proxyBaseUrl,
    ANTHROPIC_API_KEY: turn.open.proxyToken,
    CLAUDE_CONFIG_DIR: conversationDir(turn.dataDir),
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    // A stored session that cannot be resumed ends in a result naming why, so the loop can start the turn afresh.
    CLAUDE_CODE_STARTUP_FAILURE_RESULTS: '1',
    // Every hand-over runs in the foreground: the Coordinator waits for the Role, and the turn ends after both have.
    CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1',
    DISABLE_TELEMETRY: '1',
    DISABLE_ERROR_REPORTING: '1',
    DISABLE_AUTOUPDATER: '1',
  };
}

const GUARD_TOOL_NAMES: readonly string[] = LOOP_ROLES.flatMap(roleTools);
const HANDED_TO: keyof DelegationInput = 'subagent_type';
const ISOLATION: keyof DelegationInput = 'isolation';
const MODEL: keyof DelegationInput = 'model';
const BACKGROUND: keyof DelegationInput = 'run_in_background';

export const NOT_A_ROLE = 'Sthyra OS hands work only to the Material Role or the Technical Role.';
export const NOT_HERE = 'Sthyra OS runs every Role on this workstation, in the same conversation, through the Guard.';
export const NOT_ITS_MODEL = 'Sthyra OS runs each Role on the model set for it in Settings.';
export const NOT_IN_BACKGROUND = 'Sthyra OS waits for each Role to finish its work before the conversation goes on.';

/** The model Settings gives each Role the Coordinator hands work to. */
export type RoleModels = Partial<Record<WorkingRoleId, string>>;

/**
 * Why a hand-over is refused, or null when it may go. An allow-list: only to Material or Technical (never a helper the
 * SDK brings itself, such as general-purpose, Explore, Plan or a fork of the Coordinator); with no `isolation` at all
 * (a copy of a folder, or another machine); with `model` absent or that Role's own setting in `models` (where none is
 * known, any model is refused); and with `run_in_background` false or absent.
 */
export function handOverRefusal(input: unknown, models: RoleModels = {}): string | null {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return NOT_A_ROLE;
  if (ISOLATION in input) return NOT_HERE;
  const fields = input as Record<string, unknown>;
  const to: unknown = fields[HANDED_TO];
  if (typeof to !== 'string' || !(WORKING_ROLES as readonly string[]).includes(to)) return NOT_A_ROLE;
  const model: unknown = fields[MODEL];
  if (model !== undefined && model !== models[to as WorkingRoleId]) return NOT_ITS_MODEL;
  const background: unknown = fields[BACKGROUND];
  if (background !== undefined && background !== false) return NOT_IN_BACKGROUND;
  return null;
}

// The SDK's hook types, read from its options (types.ts brings the SDK's types in).
type HookMatcher = NonNullable<NonNullable<QueryOptions['hooks']>['PreToolUse']>[number];
type HookCallback = HookMatcher['hooks'][number];

/**
 * Runs before every call of the delegation tool, whatever the permission rules say: the program does not ask
 * canUseTool for that tool (not even with it left out of `allowedTools`: T28, T30), so this is the check that runs.
 * A refused hand-over never starts: no Role, no route, no Guard call. One it lets go is left to the permission rules
 * (no decision is given). Made for one turn, with the Role models of its Settings.
 */
export function handOverHook(models: RoleModels): HookCallback {
  return async (input) => {
    const refused = input.hook_event_name === 'PreToolUse' ? handOverRefusal(input.tool_input, models) : NOT_A_ROLE;
    if (refused === null) return {};
    return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: refused } };
  };
}

/**
 * Allows the three Roles' Guard tools, and a hand-over the hook would let go; denies every other tool. For hand-overs
 * a second line behind the hook, should a version of the program ask it. Made for one turn, as the hook is.
 */
export function canUseToolFor(models: RoleModels): CanUseTool {
  return async (name, input) => {
    if (GUARD_TOOL_NAMES.includes(name)) return { behavior: 'allow' };
    if (name === DELEGATION_TOOL) {
      const refused = handOverRefusal(input, models);
      return refused === null ? { behavior: 'allow' } : { behavior: 'deny', message: refused };
    }
    return { behavior: 'deny', message: "Sthyra OS gives each Role only the Guard's two tools." };
  };
}

function roleSetting(settings: Settings, role: LoopRoleId): RoleSetting {
  const found = settings.roles.find((r) => r.role === role);
  if (!found) throw new Error(`The Guard sent no settings for the ${role} Role.`);
  return found;
}

/** Each working Role's model, from Settings: the only one a hand-over to it may name. */
export function roleModels(settings: Settings): RoleModels {
  return { material: roleSetting(settings, 'material').model, technical: roleSetting(settings, 'technical').model };
}

/** A Role the Coordinator hands work to: its own route inline, its own two tools, the other Roles' routes refused. */
function workingRole(turn: TurnInput, settings: Settings, role: WorkingRoleId): RoleDefinition {
  const setting = roleSetting(settings, role);
  return {
    description: setting.does,
    prompt: rolePrompt(turn.briefing, setting, turn.today),
    tools: roleTools(role),
    disallowedTools: LOOP_ROLES.filter((other) => other !== role).map((other) => `mcp__${serverName(other)}`),
    // [key] 7: confirm the Role model aliases (fable, opus, sonnet) resolve for the studio key's account.
    model: setting.model,
    mcpServers: [{ [serverName(role)]: roleRoute(turn, role) }],
  };
}

export function buildQueryOptions(turn: TurnInput, settings: Settings): QueryOptions {
  const coordinator = roleSetting(settings, 'coordinator');
  const models = roleModels(settings);
  return {
    // The delegation tool is itself a built-in tool (BUILTIN_TOOL_NAMES), so `[]` would take it away too.
    tools: [DELEGATION_TOOL],
    settingSources: [],
    strictMcpConfig: true,
    mcpServers: { [serverName('coordinator')]: roleRoute(turn, 'coordinator') },
    // Over stdin, so the Role tokens never appear on a command line.
    mcpServersDelivery: 'initialize',
    agents: { material: workingRole(turn, settings, 'material'), technical: workingRole(turn, settings, 'technical') }, // conventions: allow agent the SDK's option name
    allowedTools: [...roleTools('coordinator'), DELEGATION_TOOL],
    canUseTool: canUseToolFor(models),
    // Every hand-over passes the hook first; if the hook cannot answer, the hand-over is refused, not let through.
    hooks: { PreToolUse: [{ matcher: DELEGATION_TOOL, hooks: [handOverHook(models)], onFailure: 'block' }] },
    // Every tool not allowed above goes to canUseTool, never to a model's judgement.
    permissionMode: 'default',
    // [key] 7: confirm the Coordinator's model alias resolves for the studio key's account.
    model: coordinator.model,
    systemPrompt: coordinatorPrompt(turn.briefing, coordinator, turn.today),
    // The person's text goes as written: no `@path` reads a file from the workstation, no `/` runs a command.
    verbatimPrompts: true,
    // Text of the Roles the Coordinator hands work to comes through too, so the chat shows who wrote what.
    forwardSubagentText: true,
    maxBudgetUsd: turn.open.headroomCents / 100,
    ...(turn.sdkSession ? { resume: turn.sdkSession } : {}),
    // A fixed working folder: the SDK files a session under its folder, so resuming needs the same one.
    cwd: conversationDir(turn.dataDir),
    env: sdkEnv(turn),
  };
}
