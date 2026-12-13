// The conversation loop (architecture 7, ADR-0007). One message from the person is one turn of Anthropic's SDK:
// the Guard opens the turn (Role tokens, a proxy token, the headroom under the cap), the SDK runs the Coordinator
// and the Roles it hands work to, and the stream is written back into the chat through the Guard.
// The turn is always closed, whatever happens, so its tokens are revoked and its spend written. When the SDK session
// stored for the Project can no longer be picked up again, it is cleared and the turn starts afresh, once, with a notice.

import { CAP_REACHED, notice, relayToChat } from './blocks.js';
import { isoDate } from './context.js';
import { buildQueryOptions, makeConversationFolders } from './options.js';
import type {
  AttachmentInput,
  ChatBlock,
  ConversationGuard,
  HostEnv,
  LoopInput,
  OpenTurn,
  QueryFn,
  SDKMessage,
  SessionBriefing,
  Settings,
} from './types.js';

/** The SDK's startup failure for a stored session it cannot find (sdk.d.ts `SDKStartupFailureReason`). */
export const RESUME_NOT_FOUND = 'resume_target_not_found';
export const STARTED_AFRESH = 'The earlier conversation of this Project could not be picked up again, so this request starts a new one.';

export interface ConversationLoopDeps {
  guard: ConversationGuard;
  /** The SDK's `query`, or `scriptedQuery` in tests. */
  query: QueryFn;
  now: () => Date;
  /** The Guard's data folder (C6), for `<data>/conversation`. */
  dataDir: string;
  /** Default: this process's platform and environment. */
  host?: HostEnv;
}

export interface ConversationLoop {
  send(projectId: string, input: LoopInput): Promise<void>;
}

/** What the session was started with: its briefing and its date, so its prompts stay the same from turn to turn. */
interface SessionStart {
  sdkSession: string | null;
  briefing: SessionBriefing;
  today: string;
}

function person(settings: Settings) {
  const seat = settings.seats.find((s) => s.current) ?? settings.seats[0];
  if (!seat) throw new Error('No Seat is named on this workstation.');
  return seat.person;
}

/** The person's message as the chat shows it. Pictures are never passed to the AI by this loop. */
function personBlocks(text: string, attachments: AttachmentInput[]): ChatBlock[] {
  const blocks: ChatBlock[] = attachments.map((a) => ({ type: 'attachment', fileName: a.fileName, media: a.media, withheldFromAi: true }));
  if (text) blocks.push({ type: 'text', text });
  return blocks;
}

/**
 * The stream, read until its first message that is not a system one. Null when that message is the result saying the
 * stored session could not be resumed (nothing of it reached the chat); otherwise the whole stream, from its start.
 */
async function unlessResumeFailed(stream: AsyncIterable<SDKMessage>): Promise<AsyncIterable<SDKMessage> | null> {
  const iterator = stream[Symbol.asyncIterator]();
  const held: SDKMessage[] = [];
  let next = await iterator.next();
  while (!next.done && next.value.type === 'system') {
    held.push(next.value);
    next = await iterator.next();
  }
  if (!next.done && next.value.type === 'result' && next.value.subtype !== 'success' && next.value.startup_failure_reason === RESUME_NOT_FOUND) {
    await iterator.return?.();
    return null;
  }
  const first = next;
  return (async function* () {
    yield* held;
    if (first.done) return;
    yield first.value;
    for (let more = await iterator.next(); !more.done; more = await iterator.next()) yield more.value;
  })();
}

function promptFor(text: string, attachments: AttachmentInput[]): string {
  if (attachments.length === 0) return text;
  const kept = `The artist attached ${attachments.map((a) => a.fileName).join(', ')}. They stay on this workstation and are not shown to you.`;
  return text ? `${text}\n\n${kept}` : kept;
}

export function createConversationLoop(deps: ConversationLoopDeps): ConversationLoop {
  const { guard, query, now, dataDir } = deps;
  const host: HostEnv = deps.host ?? { platform: process.platform, env: process.env };
  const sessions = new Map<string, SessionStart>();

  /** The briefing is read on a session's first turn, and again only when the app no longer holds it. */
  async function sessionStart(projectId: string, sdkSession: string | null): Promise<SessionStart> {
    const held = sessions.get(projectId);
    if (held && held.sdkSession === sdkSession) return held;
    const start = { sdkSession, briefing: await guard.rules.briefing(projectId), today: isoDate(now()) };
    sessions.set(projectId, start);
    return start;
  }

  async function runTurn(projectId: string, input: LoopInput, open: OpenTurn, closeTurn: () => Promise<void>): Promise<void> {
    const text = input.text.trim();
    const attachments = input.attachments ?? [];
    const settings = await guard.settings.get();
    await guard.conversation.appendMessage(projectId, { kind: 'person', person: person(settings) }, personBlocks(text, attachments));
    if (open.headroomCents <= 0) {
      await guard.conversation.appendMessage(projectId, { kind: 'guard' }, [notice(CAP_REACHED)]);
      return;
    }
    let start = await sessionStart(projectId, await guard.conversation.sdkSession(projectId));
    await makeConversationFolders(dataDir, host.platform);
    const run = (from: SessionStart) =>
      query({
        prompt: promptFor(text, attachments),
        options: buildQueryOptions({ open, sdkSession: from.sdkSession, briefing: from.briefing, today: from.today, dataDir, host }, settings),
      });
    let stream = await unlessResumeFailed(run(start));
    if (stream === null) {
      // The stored session is gone (its files were cleared, or it was written elsewhere): forget it and start afresh, once.
      await guard.conversation.setSdkSession(projectId, null);
      sessions.delete(projectId);
      await guard.conversation.appendMessage(projectId, { kind: 'guard' }, [{ type: 'notice', tone: 'info', text: STARTED_AFRESH }]);
      start = await sessionStart(projectId, null);
      stream = run(start);
    }
    const { sdkSession } = await relayToChat(stream, { projectId, guard, roles: settings.roles, closeTurn });
    if (sdkSession) sessions.set(projectId, { ...start, sdkSession });
  }

  async function send(projectId: string, input: LoopInput): Promise<void> {
    if (!input.text.trim() && (input.attachments ?? []).length === 0) throw new Error('A message needs text or an attachment.');
    const open = await guard.ai.openTurn(projectId);
    let closed = false;
    const closeTurn = async () => {
      if (closed) return;
      closed = true;
      await guard.ai.closeTurn(open.turnId);
    };
    let failure: { error: unknown } | null = null;
    try {
      await runTurn(projectId, input, open, closeTurn);
    } catch (error) {
      failure = { error };
    }
    try {
      await closeTurn();
    } catch (error) {
      failure ??= { error };
    }
    if (failure) throw failure.error;
  }

  return { send };
}
