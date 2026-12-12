// A GuardClient that forwards every call to a Guard behind a transport (the preload bridge, or a wire client in tests).
// It holds no network code: `invoke` and `subscribe` are handed in.

import type { GuardClient, SampleGuard } from '../client';
import type { GuardDescription, WireReply } from '../bridge';
import { GuardError, type GuardEvent } from '../types';

export interface RemoteGuardOptions {
  description: GuardDescription;
  invoke(method: string, args: unknown[]): Promise<WireReply>;
  subscribe(listener: (event: GuardEvent) => void): () => void;
}

export function createRemoteGuard({ description, invoke, subscribe }: RemoteGuardOptions): GuardClient {
  const members: Record<string, Record<string, (...args: unknown[]) => Promise<unknown>>> = {};
  for (const method of description.methods) {
    const dot = method.indexOf('.');
    if (dot <= 0) continue;
    const member = method.slice(0, dot);
    const name = method.slice(dot + 1);
    if (member === 'demo' && !description.demo) continue;
    (members[member] ??= {})[name] = async (...args: unknown[]) => {
      let end = args.length;
      while (end > 0 && args[end - 1] === undefined) end -= 1;
      const reply = await invoke(method, args.slice(0, end));
      if (!reply.ok) throw new GuardError(reply.error.code, reply.error.message, reply.error.details);
      return reply.value;
    };
  }
  const { fixedAt, offsetMs } = description.clock;
  const guard = {
    source: description.source,
    now: () => (fixedAt ? new Date(fixedAt) : new Date(Date.now() + offsetMs)),
    subscribe,
    ...members,
  };
  if (!description.demo) delete (guard as { demo?: unknown }).demo;
  return guard as unknown as SampleGuard;
}
