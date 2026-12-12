// One turn's SDK options, built by a pure function. They decide what the AI can reach: no built-in tool except the
// SDK's delegation tool, no settings files, no MCP server except each Role's own Guard route with that Role's
// token, and an environment of nine names. The Guard checks each Role's token on every call (C7); these options
// are the first of the two checks of architecture 7.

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

/** The SDK process's whole environment. Nothing of the workstation's passes but PATH and the home folder. */
export function sdkEnv(turn: TurnInput): Record<string, string> {
  const { platform, env: host } = turn.host;
  // [win] 11, C8: prove the SDK's process starts on Windows with only PATH and USERPROFILE (SystemRoot, TEMP and APPDATA may be needed).
  const home = platform === 'win32' ? 'USERPROFILE' : 'HOME';
  const passed: Record<string, string> = {};
  if (host.PATH) passed.PATH = host.PATH;
  if (host[home]) passed[home] = host[home];
  return {
    ...passed,
    ANTHROPIC_BASE_URL: turn.open.proxyBaseUrl,
    ANTHROPIC_API_KEY: turn.open.proxyToken,
    CLAUDE_CONFIG_DIR: conversationDir(turn.dataDir),
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    DISABLE_TELEMETRY: '1',
    DISABLE_ERROR_REPORTING: '1',
    DISABLE_AUTOUPDATER: '1',
  };
}

const GUARD_TOOL_NAMES: readonly string[] = LOOP_ROLES.flatMap(roleTools);
const HANDED_TO: keyof DelegationInput = 'subagent_type';

/** Allows the three Roles' Guard tools, and handing work to Material or Technical; denies every other tool. */
export const canUseTool: CanUseTool = async (name, input) => {
  if (GUARD_TOOL_NAMES.includes(name)) return { behavior: 'allow' };
  if (name === DELEGATION_TOOL) {
    const to = input[HANDED_TO];
    if (typeof to === 'string' && (WORKING_ROLES as readonly string[]).includes(to)) return { behavior: 'allow' };
  }
  return { behavior: 'deny', message: "Sthyra OS gives each Role only the Guard's two tools." };
};

function roleSetting(settings: Settings, role: LoopRoleId): RoleSetting {
  const found = settings.roles.find((r) => r.role === role);
  if (!found) throw new Error(`The Guard sent no settings for the ${role} Role.`);
  return found;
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
    canUseTool,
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
