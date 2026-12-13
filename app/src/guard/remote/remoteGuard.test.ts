import { createSampleGuard } from '../sample';
import { GuardError, type GuardEvent } from '../types';
import type { GuardDescription, WireReply } from '../bridge';
import { createRemoteGuard } from './remoteGuard';

const NOW = new Date('2026-12-09T10:00:00Z');

function methodsOf(guard: object): string[] {
  const out: string[] = [];
  for (const [member, value] of Object.entries(guard)) {
    if (member === 'now' || member === 'subscribe' || !value || typeof value !== 'object') continue;
    for (const [name, fn] of Object.entries(value)) if (typeof fn === 'function') out.push(`${member}.${name}`);
  }
  return out.sort();
}

function setup(overrides: Partial<GuardDescription> = {}) {
  const sample = createSampleGuard({ latencyMs: 0, applyStepMs: 0, now: () => NOW });
  const calls: { method: string; args: unknown[] }[] = [];
  const listeners = new Set<(e: GuardEvent) => void>();
  const invoke = async (method: string, args: unknown[]): Promise<WireReply> => {
    calls.push({ method, args });
    const [member, name] = method.split('.');
    const target = (sample as unknown as Record<string, Record<string, (...a: unknown[]) => Promise<unknown>>>)[member];
    try {
      // The wire turns every null argument back into "absent".
      const wireArgs = (JSON.parse(JSON.stringify({ args })) as { args: unknown[] }).args.map((a) => (a === null ? undefined : a));
      const value = await target[name](...wireArgs);
      return JSON.parse(JSON.stringify(value === undefined ? { ok: true } : { ok: true, value })) as WireReply;
    } catch (error) {
      if (!(error instanceof GuardError)) throw error;
      return JSON.parse(JSON.stringify({ ok: false, error: { code: error.code, message: error.message, details: error.details } })) as WireReply;
    }
  };
  const description: GuardDescription = {
    source: 'stand-in',
    demo: true,
    clock: { fixedAt: NOW.toISOString(), offsetMs: 0 },
    methods: methodsOf(sample),
    ...overrides,
  };
  const guard = createRemoteGuard({
    description,
    invoke,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  });
  return { guard, sample, calls, listeners, description };
}

describe('createRemoteGuard', () => {
  it('returns values that come back as JSON', async () => {
    const { guard, sample } = setup();
    expect(await guard.projects.list()).toEqual(JSON.parse(JSON.stringify(await sample.projects.list())));
    expect(await guard.projects.get('veranza')).toMatchObject({ id: 'veranza' });
  });

  it('keeps undefined and null apart', async () => {
    const reply: Record<string, WireReply> = { 'a.nothing': { ok: true }, 'a.nil': { ok: true, value: null } };
    const guard = createRemoteGuard({
      description: { source: 'stand-in', demo: false, clock: { fixedAt: null, offsetMs: 0 }, methods: ['a.nothing', 'a.nil'] },
      invoke: async (method) => reply[method],
      subscribe: () => () => undefined,
    }) as unknown as { a: { nothing(): Promise<unknown>; nil(): Promise<unknown> } };
    expect(await guard.a.nothing()).toBeUndefined();
    expect(await guard.a.nil()).toBeNull();
  });

  it('drops trailing undefined arguments and keeps the ones before them', async () => {
    const { guard, calls } = setup();
    await guard.history.list('veranza', undefined);
    await guard.scene.objects('veranza', undefined as never);
    expect(calls[0]).toEqual({ method: 'history.list', args: ['veranza'] });
    expect(calls[1].args).toEqual(['veranza']);
  });

  it('throws a GuardError with its code, message and details', async () => {
    const { guard } = setup();
    const error = await guard.projects.get('nope').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GuardError);
    expect((error as GuardError).code).toBe('not-found');
    const withDetails = createRemoteGuard({
      description: { source: 'max', demo: false, clock: { fixedAt: null, offsetMs: 0 }, methods: ['a.fail'] },
      invoke: async () => ({ ok: false, error: { code: 'invalid-state', message: 'No.', details: { objectNames: ['Wall'] } } }),
      subscribe: () => () => undefined,
    }) as unknown as { a: { fail(): Promise<unknown> } };
    const thrown = (await withDetails.a.fail().catch((e: unknown) => e)) as GuardError;
    expect(thrown).toBeInstanceOf(GuardError);
    expect(thrown.details).toEqual({ objectNames: ['Wall'] });
    expect(thrown.message).toBe('No.');
  });

  it('has demo only when the description says so', () => {
    expect(setup().guard.demo).toBeDefined();
    const without = setup({ demo: false });
    expect(without.guard.demo).toBeUndefined();
    expect('demo' in without.guard).toBe(false);
  });

  it('builds plain objects whose keys are the sample Guard\'s', () => {
    const { guard, sample } = setup();
    expect(Object.keys(guard.projects).sort()).toEqual(Object.keys(sample.projects).sort());
    expect(Object.keys(guard.scene).sort()).toEqual(Object.keys(sample.scene).sort());
  });

  it('reads the clock and the source from the description', () => {
    const fixed = setup();
    expect(fixed.guard.now().toISOString()).toBe(NOW.toISOString());
    expect(fixed.guard.source).toBe('stand-in');
    const live = setup({ clock: { fixedAt: null, offsetMs: 60_000 }, source: 'max' });
    const delta = live.guard.now().getTime() - Date.now();
    expect(delta).toBeGreaterThan(59_000);
    expect(delta).toBeLessThan(61_000);
  });

  it('passes events through subscribe', () => {
    const { guard, listeners } = setup();
    const seen: GuardEvent[] = [];
    const stop = guard.subscribe((e) => seen.push(e));
    for (const l of listeners) l({ topic: 'changes', projectId: 'veranza' });
    stop();
    expect(seen).toEqual([{ topic: 'changes', projectId: 'veranza' }]);
    expect(listeners.size).toBe(0);
  });
});
