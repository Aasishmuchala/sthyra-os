// Lets one vector file run twice: against the in-process sample Guard (as always), or, when STHYRA_GUARD_UNDER_TEST is
// set by the parity config, against a Guard server over the wire.

import { createSampleGuard } from '../src/guard/sample';
import type { SampleGuard, SampleGuardOptions } from '../src/guard/client';
import type { GuardDescription, WireReply } from '../src/guard/bridge';
import { createRemoteGuard } from '../src/guard/remote';
import { createWireTransport, type WireTransport } from '../shared/guardWire';

const NOT_BUILT = 'Not built yet.';

type Marked = typeof globalThis & { __sthyraNotBuilt?: boolean };

/** True when this process runs the parity config. */
export const underParity = () => Boolean(process.env.STHYRA_GUARD_UNDER_TEST);

/** The names of every `member.method` of a sample Guard. */
function methodsOf(guard: object): string[] {
  const out: string[] = [];
  for (const [member, value] of Object.entries(guard)) {
    if (member === 'now' || member === 'subscribe' || !value || typeof value !== 'object') continue;
    for (const [name, fn] of Object.entries(value)) if (typeof fn === 'function') out.push(`${member}.${name}`);
  }
  return out.sort();
}

export function createGuardUnderTest(options: SampleGuardOptions): SampleGuard {
  if (!process.env.STHYRA_GUARD_UNDER_TEST) return createSampleGuard(options);
  const baseUrl = process.env.STHYRA_PARITY_URL;
  if (!baseUrl) throw new Error('STHYRA_PARITY_URL is not set: run this through vitest.parity.config.ts.');

  // The names of members and methods come from a local sample Guard; every answer comes from the server.
  const local = createSampleGuard({ latencyMs: 0 });
  const fixedAt = options.now ? options.now().toISOString() : null;
  const description: GuardDescription = { source: 'stand-in', demo: true, clock: { fixedAt, offsetMs: 0 }, methods: methodsOf(local) };

  const body: Record<string, unknown> = {};
  if (fixedAt) body.now = fixedAt;
  if (options.applyStepMs !== undefined) body.applyStepMs = options.applyStepMs;
  if (options.failAreas) body.failAreas = options.failAreas;
  if (options.setupComplete !== undefined) body.setupComplete = options.setupComplete;
  if (options.initialTheme) body.initialTheme = options.initialTheme;

  const ready: Promise<WireTransport> = fetch(`${baseUrl}/_test/worlds`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
    .then((response) => response.json() as Promise<{ worldId: string }>)
    .then(({ worldId }) => createWireTransport({ baseUrl, headers: { 'X-Sthyra-World': worldId } }));
  ready.catch(() => undefined);

  const invoke = async (method: string, args: unknown[]): Promise<WireReply> => {
    const transport = await ready;
    const reply = await transport.invoke(method, args);
    if (!reply.ok && reply.error.message === NOT_BUILT) (globalThis as Marked).__sthyraNotBuilt = true;
    return reply;
  };
  const subscribe: Parameters<typeof createRemoteGuard>[0]['subscribe'] = (listener) => {
    let stop: (() => void) | null = null;
    let cancelled = false;
    void ready.then((transport) => {
      if (!cancelled) stop = transport.subscribe(listener);
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  };
  const remote = createRemoteGuard({ description, invoke, subscribe });
  // Tests that read the clock get the same answer as the sample Guard: the test's own clock, else the real one.
  return Object.assign(remote, { now: () => (options.now ? options.now() : new Date()) }) as SampleGuard;
}
