// The conversation loop's shapes: the Guard methods it calls (C7), one turn's inputs, and the SDK types it is
// written against. Every SDK type comes in through this file, so the SDK's package name appears once.

import type {
  AgentDefinition,
  BUILTIN_TOOL_NAMES,
  CanUseTool,
  McpHttpServerConfig,
  Options,
  PermissionResult,
  SDKAssistantMessage,
  SDKMessage,
  SDKResultMessage,
  query,
} from '@anthropic-ai/claude-agent-sdk';
import type { AgentInput } from '@anthropic-ai/claude-agent-sdk/sdk-tools';
import type {
  AttachmentInput,
  ChatAuthor,
  ChatBlock,
  ChatMessage,
  Conversation,
  RefusalCode,
  RequestOutcome,
  RoleId,
  RoleSetting,
  SessionBriefing,
  Settings,
} from '../../src/guard/types.js';

export type { CanUseTool, McpHttpServerConfig, PermissionResult, SDKAssistantMessage, SDKMessage, SDKResultMessage };
export type {
  AttachmentInput,
  ChatAuthor,
  ChatBlock,
  ChatMessage,
  Conversation,
  RefusalCode,
  RequestOutcome,
  RoleId,
  RoleSetting,
  SessionBriefing,
  Settings,
};

export type QueryOptions = Options;

/** How a Role the Coordinator hands work to is defined for the SDK. */
export type RoleDefinition = AgentDefinition;

/** What the SDK's delegation tool is called with (sdk-tools.d.ts). */
export type DelegationInput = AgentInput;

/** A built-in tool name of this SDK version (sdk.d.ts). */
export type BuiltinToolName = (typeof BUILTIN_TOOL_NAMES)[number];

/** The part of the SDK's `query` the loop uses. The real `query` fits it; so does `scriptedQuery`. */
export type QueryFn = (params: { prompt: string; options: QueryOptions }) => AsyncIterable<SDKMessage>;

/** The SDK's own `query`, for the check that it fits `QueryFn`. */
export type SdkQuery = typeof query;

/** The Roles of Stage 1: the Coordinator, and the two it hands work to. */
export type LoopRoleId = Extract<RoleId, 'coordinator' | 'material' | 'technical'>;
export type WorkingRoleId = Exclude<LoopRoleId, 'coordinator'>;

/** `ai.openTurn` (C7). */
export interface OpenTurn {
  turnId: string;
  /** One token per Role, for that Role's MCP route only. Held in memory, revoked when the session ends. */
  roleTokens: Record<LoopRoleId, string>;
  /** The Guard's MCP address, `http://127.0.0.1:<port>/mcp`. A Role's route is `<mcpUrl>/role/<roleId>`. */
  mcpUrl: string;
  /** `<guard>/anthropic/<turnId>` (C8). */
  proxyBaseUrl: string;
  /** A random token for this turn only, sent as the SDK's key. Never a studio key. */
  proxyToken: string;
  /** What the Project may still spend this month, with this turn open. */
  headroomCents: number;
}

/** The Guard as the loop sees it: the app-internal methods of C7 and three reads. Called by the Electron main process only. */
export interface ConversationGuard {
  ai: {
    openTurn(projectId: string): Promise<OpenTurn>;
    closeTurn(turnId: string): Promise<{ costCents: number }>;
  };
  conversation: {
    get(projectId: string): Promise<Conversation>;
    appendMessage(projectId: string, author: ChatAuthor, blocks: ChatBlock[]): Promise<ChatMessage>;
    sdkSession(projectId: string): Promise<string | null>;
    /** Null clears it: the next turn starts a new SDK session. */
    setSdkSession(projectId: string, sdkSessionId: string | null): Promise<void>;
  };
  rules: {
    briefing(projectId: string): Promise<SessionBriefing>;
  };
  settings: {
    get(): Promise<Settings>;
  };
}

/** What the person sent: free text, and files attached to it. */
export interface LoopInput {
  text: string;
  attachments?: AttachmentInput[];
}

/** The workstation's environment, read once; only PATH is passed on (the SDK process gets its own home folder inside the Guard's data folder). */
export interface HostEnv {
  platform: string;
  env: Record<string, string | undefined>;
}

/** Everything one turn's SDK options are built from. */
export interface TurnInput {
  open: OpenTurn;
  /** The SDK session to resume, from `conversation.sdkSession`; null on a session's first turn. */
  sdkSession: string | null;
  /** The session briefing the prompts are written from, read on the session's first turn. */
  briefing: SessionBriefing;
  /** The date the session started, `YYYY-MM-DD`. */
  today: string;
  /** The Guard's data folder (C6). The SDK's own files go to `<dataDir>/conversation`. */
  dataDir: string;
  host: HostEnv;
}
