// The SDK's stream, written into the chat. Text becomes `text` blocks of the Role that wrote it; each result of
// guard_submit (a RequestOutcome as JSON text) becomes a `look-result`, `change`, `quote` or `refusal`, as the sample
// Guard's conversation shows them. On the result message the SDK session is saved and the turn closed.

import { DELEGATION_TOOL, GUARD_TOOLS, LOOP_ROLES, WORKING_ROLES, toolName, type GuardToolName } from './options.js';
import type {
  ChatAuthor,
  ChatBlock,
  ConversationGuard,
  LoopRoleId,
  RefusalCode,
  RequestOutcome,
  RoleSetting,
  SDKMessage,
  SDKResultMessage,
  WorkingRoleId,
} from './types.js';

export interface ChatPost {
  author: ChatAuthor;
  blocks: ChatBlock[];
}

export const CAP_REACHED = 'This Project has reached its monthly cap. Raise it in Settings to go on.';
export const STOPPED = 'The AI stopped before it finished this request. Look at Changes and History for what it made.';
const UNDER_STANDING_APPROVAL = 'Applied under your Standing Approval for this session.';

export const notice = (text: string): ChatBlock => ({ type: 'notice', tone: 'warning', text });

const GUARD: ChatAuthor = { kind: 'guard' };
const byRole = (role: LoopRoleId): ChatAuthor => ({ kind: 'role', role });

/** Every Guard tool name, read back to its Role and tool. */
const GUARD_CALLS = new Map<string, { role: LoopRoleId; tool: GuardToolName }>(
  LOOP_ROLES.flatMap((role) => GUARD_TOOLS.map((tool) => [toolName(role, tool), { role, tool }] as const)),
);

const isWorkingRole = (value: unknown): value is WorkingRoleId => (WORKING_ROLES as readonly unknown[]).includes(value);

// ---------- reading a RequestOutcome ----------

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isString = (value: unknown): value is string => typeof value === 'string';
const isRows = (value: unknown): value is { label: string; value: string }[] =>
  Array.isArray(value) && value.every((row) => isRecord(row) && isString(row.label) && isString(row.value));

function asOutcome(value: unknown): RequestOutcome | null {
  if (!isRecord(value)) return null;
  switch (value.status) {
    case 'done':
      return (value.level === 'look' || value.level === 'add') && isRows(value.rows)
        ? { status: 'done', level: value.level, rows: value.rows }
        : null;
    case 'awaiting-decision':
    case 'applied-under-standing-approval':
      return isString(value.changeId) ? { status: value.status, changeId: value.changeId } : null;
    case 'quoted':
      return isString(value.quoteId) && typeof value.warning === 'boolean'
        ? { status: 'quoted', quoteId: value.quoteId, warning: value.warning }
        : null;
    case 'refused': {
      const r = value.refusal;
      return isRecord(r) && isString(r.code) && isString(r.reason) && Array.isArray(r.objectNames) && r.objectNames.every(isString)
        ? { status: 'refused', refusal: { code: r.code as RefusalCode, reason: r.reason, objectNames: r.objectNames } }
        : null;
    }
    default:
      return null;
  }
}

/** The RequestOutcome in a tool result's content: the first text part that is one. */
export function readOutcome(content: unknown): RequestOutcome | null {
  const texts = isString(content)
    ? [content]
    : Array.isArray(content)
      ? content.filter((part) => isRecord(part) && part.type === 'text' && isString(part.text)).map((part) => part.text as string)
      : [];
  for (const text of texts) {
    try {
      const outcome = asOutcome(JSON.parse(text));
      if (outcome) return outcome;
    } catch {
      // Not JSON: an error text from the SDK or the route. The AI reads it; the chat does not.
    }
  }
  return null;
}

// ---------- the stream, message by message ----------

/** Chat posts for one SDK message. Remembers each Guard call and each hand-over, so later messages can be read. */
export function createChatMapper(roles: RoleSetting[]): { posts(message: SDKMessage): ChatPost[] } {
  const calls = new Map<string, { role: LoopRoleId; tool: GuardToolName; action: string | null }>();
  const handedTo = new Map<string, WorkingRoleId>();

  function writer(parentToolUseId: string | null, roleType: string | undefined): LoopRoleId {
    if (parentToolUseId === null) return 'coordinator';
    if (isWorkingRole(roleType)) return roleType;
    return handedTo.get(parentToolUseId) ?? 'coordinator';
  }

  function lookTitle(role: LoopRoleId, action: string | null): string {
    const own = roles.find((r) => r.role === role)?.calls.find((c) => c.action === action);
    const any = roles.flatMap((r) => r.calls).find((c) => c.action === action);
    return (own ?? any)?.label ?? 'Result';
  }

  function outcomePost(role: LoopRoleId, action: string | null, outcome: RequestOutcome): ChatPost {
    switch (outcome.status) {
      case 'done':
        return { author: byRole(role), blocks: [{ type: 'look-result', title: lookTitle(role, action), rows: outcome.rows }] };
      case 'awaiting-decision':
        return { author: byRole(role), blocks: [{ type: 'change', changeId: outcome.changeId }] };
      case 'applied-under-standing-approval':
        return {
          author: byRole(role),
          blocks: [
            { type: 'notice', tone: 'info', text: UNDER_STANDING_APPROVAL },
            { type: 'change', changeId: outcome.changeId },
          ],
        };
      case 'quoted':
        return { author: byRole(role), blocks: [{ type: 'quote', quoteId: outcome.quoteId }] };
      case 'refused':
        return { author: GUARD, blocks: [{ type: 'refusal', refusal: outcome.refusal }] };
    }
  }

  function posts(message: SDKMessage): ChatPost[] {
    if (message.type === 'assistant') {
      // A message the SDK made from an error answer: its text is the SDK's, not a Role's. The result says it stopped.
      if (message.error) return [];
      const role = writer(message.parent_tool_use_id, message.subagent_type);
      const texts: ChatBlock[] = [];
      for (const block of message.message.content) {
        if (block.type === 'text' && block.text.trim()) texts.push({ type: 'text', text: block.text });
        if (block.type !== 'tool_use') continue;
        const call = GUARD_CALLS.get(block.name);
        const input = isRecord(block.input) ? block.input : {};
        if (call) calls.set(block.id, { ...call, action: isString(input.action) ? input.action : null });
        if (block.name === DELEGATION_TOOL && isWorkingRole(input.subagent_type)) handedTo.set(block.id, input.subagent_type);
      }
      return texts.length > 0 ? [{ author: byRole(role), blocks: texts }] : [];
    }
    // Tool results come back in the SDK's messages of this type; a replayed one was shown when it first came.
    if (message.type !== 'user' || ('isReplay' in message && message.isReplay)) return []; // conventions: allow user the SDK's message type
    const content = message.message.content;
    if (!Array.isArray(content)) return [];
    const out: ChatPost[] = [];
    for (const part of content) {
      if (part.type !== 'tool_result') continue;
      const call = calls.get(part.tool_use_id);
      // guard_check_decision answers a DecisionStatus, which the Change card already shows.
      if (!call || call.tool !== 'guard_submit') continue;
      const outcome = readOutcome(part.content);
      if (outcome) out.push(outcomePost(call.role, call.action, outcome));
    }
    return out;
  }

  return { posts };
}

// ---------- one turn's stream, into the chat ----------

export interface RelayOptions {
  projectId: string;
  guard: Pick<ConversationGuard, 'conversation'>;
  roles: RoleSetting[];
  /** `ai.closeTurn`, once. */
  closeTurn: () => Promise<void>;
}

function resultNotice(result: SDKResultMessage): ChatBlock | null {
  if (result.subtype === 'error_max_budget_usd') return notice(CAP_REACHED);
  if (result.subtype !== 'success' || result.is_error) return notice(STOPPED);
  return null;
}

/** Writes the stream into the chat. Returns the SDK session to resume next turn, if the result named one. */
export async function relayToChat(
  stream: AsyncIterable<SDKMessage>,
  { projectId, guard, roles, closeTurn }: RelayOptions,
): Promise<{ sdkSession: string | null }> {
  const mapper = createChatMapper(roles);
  const append = (post: ChatPost) => guard.conversation.appendMessage(projectId, post.author, post.blocks);
  let finished = false;
  let sdkSession: string | null = null;
  try {
    for await (const message of stream) {
      if (finished) continue;
      if (message.type === 'result') {
        finished = true;
        const said = resultNotice(message);
        if (said) await append({ author: GUARD, blocks: [said] });
        // A session that failed to start has nothing to resume.
        if (message.subtype === 'success' || message.startup_failure_reason === undefined) {
          await guard.conversation.setSdkSession(projectId, message.session_id);
          sdkSession = message.session_id;
        }
        await closeTurn();
        continue;
      }
      for (const post of mapper.posts(message)) await append(post);
    }
  } catch (error) {
    if (!finished) await append({ author: GUARD, blocks: [notice(STOPPED)] }).catch(() => undefined);
    throw error;
  }
  if (!finished) await append({ author: GUARD, blocks: [notice(STOPPED)] });
  return { sdkSession };
}
