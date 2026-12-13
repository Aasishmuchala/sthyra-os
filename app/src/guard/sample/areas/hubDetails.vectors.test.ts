// Vectors for the hubDetails area (plan N5). Each test name starts with its vector id.

import { createGuardUnderTest as createSampleGuard } from '../../../../test-support';
import { GuardError } from '../../types';

const NOW = new Date('2026-12-09T10:00:00Z');
const fresh = () => createSampleGuard({ latencyMs: 0, applyStepMs: 0, now: () => NOW });

async function rejection(promise: Promise<unknown>): Promise<GuardError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(GuardError);
    return error as GuardError;
  }
  throw new Error('expected the call to reject');
}

describe('hubDetails vectors', () => {
  it('HB1 extension(maxslim) has documentation, settings and a run whose detail names chg-0122', async () => {
    const g = fresh();
    const maxslim = await g.hub.extension('maxslim');
    expect(maxslim.name).toBe('MaxSlim');
    expect(maxslim.documentation.length).toBeGreaterThan(0);
    expect(maxslim.settings.length).toBeGreaterThan(0);
    const failed = Object.entries(maxslim.runDetail).find(([, d]) => d.changeId === 'chg-0122');
    expect(failed).toBeDefined();
    const [runId, detail] = failed!;
    expect(detail.afterCheck).toBe('changed-more-than-declared');
    expect(detail.undone).toBe(true);
    expect(detail.error).toBeTruthy();
    const run = maxslim.recentRuns.find((r) => r.id === runId);
    expect(run?.outcome).toBe('failed');
    expect(run?.commandName).toBe('slim-scene');
    // Every command has its detail, and every need says whether it is met.
    for (const command of maxslim.commands) expect(maxslim.commandDetail[command.id]).toBeDefined();
    expect(maxslim.needsDetail.some((n) => n.name.startsWith('Forest Pack') && !n.met)).toBe(true);
    expect(maxslim.needsDetail.find((n) => n.name === '3ds Max 2026')?.met).toBe(true);
    expect(maxslim.roles).toContain('technical');
    // The Hub's list is untouched by the detail.
    const list = await g.hub.extensions();
    expect(list.find((e) => e.id === 'maxslim')).not.toHaveProperty('documentation');
    expect((await rejection(g.hub.extension('nope'))).code).toBe('not-found');
  });

  it('HB2 setExtensionSetting rejects a value outside the options; a valid one is returned next time', async () => {
    const g = fresh();
    const before = await g.hub.extension('maxslim');
    const choice = before.settings.find((s) => s.kind === 'choice')!;
    expect(choice).toBeDefined();
    expect((await rejection(g.hub.setExtensionSetting('maxslim', choice.id, 'not an option'))).code).toBe('invalid-input');
    expect((await g.hub.extension('maxslim')).settings.find((s) => s.id === choice.id)!.value).toBe(choice.value);

    const other = choice.options!.find((o) => o !== choice.value)!;
    await g.hub.setExtensionSetting('maxslim', choice.id, other);
    expect((await g.hub.extension('maxslim')).settings.find((s) => s.id === choice.id)!.value).toBe(other);

    const toggle = before.settings.find((s) => s.kind === 'switch')!;
    expect((await rejection(g.hub.setExtensionSetting('maxslim', toggle.id, 'yes'))).code).toBe('invalid-input');
    await g.hub.setExtensionSetting('maxslim', toggle.id, !toggle.value);
    expect((await g.hub.extension('maxslim')).settings.find((s) => s.id === toggle.id)!.value).toBe(!toggle.value);

    expect((await rejection(g.hub.setExtensionSetting('maxslim', 'no-such-setting', true))).code).toBe('not-found');
    expect((await rejection(g.hub.setExtensionSetting('nope', choice.id, other))).code).toBe('not-found');
  });

  it('HB3 a waiting maxslim.slim-scene Change appears in waitingChanges', async () => {
    const g = fresh();
    expect((await g.hub.extension('maxslim')).waitingChanges).toEqual([]);
    const outcome = await g.tools.submit({
      projectId: 'veranza',
      role: 'technical',
      requestKind: 'extension-command',
      action: 'maxslim.slim-scene',
    });
    expect(outcome.status).toBe('awaiting-decision');
    const changeId = (outcome as { changeId: string }).changeId;
    const detail = await g.hub.extension('maxslim');
    expect(detail.waitingChanges.map((c) => c.id)).toEqual([changeId]);
    expect((await g.hub.extension('matforge')).waitingChanges).toEqual([]);

    // Switched off, approving it is refused by the existing rule; once rejected it no longer waits.
    await g.decisions.reject(changeId);
    expect((await g.hub.extension('maxslim')).waitingChanges).toEqual([]);
  });

  it('HB4 connector(higgsfield).keyPresent follows removeKey; Poliigon waits on a drafted written answer', async () => {
    const g = fresh();
    const higgsfield = await g.hub.connector('higgsfield');
    expect(higgsfield.keyId).toBe('key-higgsfield');
    expect(higgsfield.keyPresent).toBe(true);
    expect(higgsfield.spendLines.reduce((sum, l) => sum + l.cents, 0)).toBe(higgsfield.spendCents);
    await g.settings.removeKey('key-higgsfield');
    const after = await g.hub.connector('higgsfield');
    expect(after.keyPresent).toBe(false);
    expect(after.state).toBe('signed-out');

    const poliigon = await g.hub.connector('poliigon');
    expect(poliigon.writtenAnswer?.state).toBe('drafted');
    expect((await g.hub.connector('cosmos')).writtenAnswer?.state).toBe('drafted');
    expect(poliigon.keyId).toBeNull();
    expect((await g.hub.connector('polyhaven')).writtenAnswer).toBeNull();
    expect((await rejection(g.hub.connector('nope'))).code).toBe('not-found');

    const sdk = await g.hub.sdk();
    expect(sdk.sections.length).toBeGreaterThanOrEqual(4);
  });
});
