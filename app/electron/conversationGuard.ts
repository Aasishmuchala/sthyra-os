// The conversation loop's Guard (conversation/types.ts `ConversationGuard`) over the wire the bridge already holds
// (shared/guardWire.ts, with the app secret). conversation/ is checked with nodenext resolution and cannot reach the
// wire client or src/guard, so this adapter lives here, on the main process's side. A refusal comes back as the
// GuardError the Guard answered, with its code and its sentence.

import type { WireReply } from '../src/guard/bridge.js';
import { GuardError } from '../src/guard/types.js';
import type { ConversationGuard } from './conversation/types.js';

/** One call to the Guard: `member.method` and its arguments, answered as C2 says. */
export type GuardInvoke = (method: string, args: unknown[]) => Promise<WireReply>;

async function answer<T>(invoke: GuardInvoke, method: string, args: unknown[]): Promise<T> {
  const reply = await invoke(method, args);
  if (!reply.ok) throw new GuardError(reply.error.code, reply.error.message, reply.error.details);
  return reply.value as T;
}

export function conversationGuardOver(invoke: GuardInvoke): ConversationGuard {
  return {
    ai: {
      openTurn: (projectId) => answer(invoke, 'ai.openTurn', [projectId]),
      closeTurn: (turnId) => answer(invoke, 'ai.closeTurn', [turnId]),
    },
    conversation: {
      get: (projectId) => answer(invoke, 'conversation.get', [projectId]),
      appendMessage: (projectId, author, blocks) => answer(invoke, 'conversation.appendMessage', [projectId, author, blocks]),
      sdkSession: async (projectId) => (await answer<string | null | undefined>(invoke, 'conversation.sdkSession', [projectId])) ?? null,
      setSdkSession: async (projectId, sdkSessionId) => {
        await answer(invoke, 'conversation.setSdkSession', [projectId, sdkSessionId]);
      },
    },
    rules: {
      briefing: (projectId) => answer(invoke, 'rules.briefing', [projectId]),
    },
    settings: {
      get: () => answer(invoke, 'settings.get', []),
    },
  };
}
