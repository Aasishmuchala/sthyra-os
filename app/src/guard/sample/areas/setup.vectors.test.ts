// Vectors for the setup area (plan N5). Each test name starts with its vector id.

import { createGuardUnderTest as createSampleGuard } from '../../../../test-support';
import { GuardError, type SetupStatus } from '../../types';

const NOW = new Date('2026-12-09T10:00:00Z');
const fresh = (setupComplete?: boolean) =>
  createSampleGuard({ latencyMs: 0, applyStepMs: 0, now: () => NOW, ...(setupComplete === undefined ? {} : { setupComplete }) });

async function rejection(promise: Promise<unknown>): Promise<GuardError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(GuardError);
    return error as GuardError;
  }
  throw new Error('expected the call to reject');
}

const stateOf = (status: SetupStatus, id: string) => status.steps.find((s) => s.id === id)?.state;

describe('setup vectors', () => {
  it('SU1 the default Guard has set-up complete', async () => {
    const g = fresh();
    const status = await g.setup.status();
    expect(status.complete).toBe(true);
    expect(status.steps.map((s) => s.id)).toEqual(['seat', 'guard', 'max', 'key', 'folders', 'defaults']);
    expect(status.seat?.current).toBe(true);
  });

  it('SU2 with setupComplete false set-up is incomplete and finish is refused, naming what is left', async () => {
    const g = fresh(false);
    const status = await g.setup.status();
    expect(status.complete).toBe(false);
    expect(stateOf(status, 'guard')).toBe('done');
    expect(stateOf(status, 'seat')).toBe('to-do');
    expect(stateOf(status, 'key')).toBe('to-do');
    expect(stateOf(status, 'defaults')).toBe('to-do');
    const error = await rejection(g.setup.finish());
    expect(error.code).toBe('invalid-state');
    expect(error.message).toContain('Name this Seat');
    expect(error.message).toContain('Choose the defaults');
    expect((await g.setup.status()).complete).toBe(false);
  });

  it('SU3 nameSeat needs both texts, then the current Seat has them', async () => {
    const g = fresh(false);
    expect((await rejection(g.setup.nameSeat({ personName: '', workstation: 'WS-09' }))).code).toBe('invalid-input');
    expect((await rejection(g.setup.nameSeat({ personName: 'Ravi', workstation: '   ' }))).code).toBe('invalid-input');
    const status = await g.setup.nameSeat({ personName: '  Ravi ', workstation: 'WS-09' });
    expect(stateOf(status, 'seat')).toBe('done');
    const current = (await g.settings.get()).seats.find((s) => s.current)!;
    expect(current.person.name).toBe('Ravi');
    expect(current.workstation).toBe('WS-09');
    expect(status.seat?.person.name).toBe('Ravi');
  });

  it('SU4 only 3ds Max, the key and folders may be left for later; after the remaining steps finish completes', async () => {
    const g = fresh(false);
    expect((await rejection(g.setup.skip('seat'))).code).toBe('invalid-input');
    expect((await rejection(g.setup.skip('defaults'))).code).toBe('invalid-input');
    expect((await rejection(g.setup.skip('guard'))).code).toBe('invalid-input');
    const skipped = await g.setup.skip('key');
    expect(stateOf(skipped, 'key')).toBe('skipped');

    await g.setup.nameSeat({ personName: 'Meera', workstation: 'WS-01' });
    await g.settings.setDefaultSetting('cloud-allowed');
    const before = await g.setup.status();
    expect(stateOf(before, 'defaults')).toBe('done');
    for (const step of before.steps) expect(step.state === 'done' || step.state === 'skipped').toBe(true);

    const done = await g.setup.finish();
    expect(done.complete).toBe(true);
    expect((await g.setup.status()).complete).toBe(true);
  });

  it('SU4 the key step follows storeKey and removeKey, and a key emit does not confirm the defaults', async () => {
    const g = fresh(false);
    await g.settings.storeKey('key-anthropic', 'typed-for-the-test');
    let status = await g.setup.status();
    expect(stateOf(status, 'key')).toBe('done');
    expect(stateOf(status, 'defaults')).toBe('to-do');
    await g.settings.removeKey('key-anthropic');
    status = await g.setup.status();
    expect(stateOf(status, 'key')).toBe('to-do');
    await g.settings.setDefaultCap(60000);
    expect(stateOf(await g.setup.status(), 'defaults')).toBe('done');
  });

  it('SU4 with 3ds Max not running that step may be left for later', async () => {
    const g = fresh(false);
    await g.demo!.setMaxRunning(false);
    expect(stateOf(await g.setup.status(), 'max')).toBe('to-do');
    expect(stateOf(await g.setup.skip('max'), 'max')).toBe('skipped');
  });

  it('SU5 restart makes a complete Guard incomplete and keeps the Seat and its keys', async () => {
    const g = fresh();
    await g.setup.nameSeat({ personName: 'Meera K', workstation: 'WS-01' });
    const keysBefore = (await g.settings.get()).keys.map((key) => [key.id, key.present]);
    const status = await g.setup.restart();
    expect(status.complete).toBe(false);
    expect(status.seat?.person.name).toBe('Meera K');
    const settings = await g.settings.get();
    expect(settings.seats.find((s) => s.current)?.person.name).toBe('Meera K');
    expect(settings.keys.map((key) => [key.id, key.present])).toEqual(keysBefore);
    expect((await rejection(g.setup.finish())).code).toBe('invalid-state');
  });
});
