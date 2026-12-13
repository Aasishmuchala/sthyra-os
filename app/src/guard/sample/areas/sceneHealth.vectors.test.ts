// The sceneHealth vectors (plan N5): scene checks, fixes one at a time, the files a scene depends on, drawing revisions.
// Each test name starts with its vector id.

import { createGuardUnderTest as createSampleGuard } from '../../../../test-support';
import { GuardError, type Finding, type SceneCheck } from '../../types';

const NOW = new Date('2026-12-09T10:00:00Z');
const fresh = () => createSampleGuard({ latencyMs: 0, applyStepMs: 0, now: () => NOW });

type Guard = ReturnType<typeof fresh>;

async function rejection(promise: Promise<unknown>): Promise<GuardError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(GuardError);
    return error as GuardError;
  }
  throw new Error('expected the call to reject');
}

async function health(g: Guard): Promise<SceneCheck> {
  const check = (await g.scene.checks('veranza')).find((c) => c.kind === 'health');
  if (!check) throw new Error('no seeded health check');
  return check;
}

async function finding(g: Guard, kind: SceneCheck['kind'], match: (f: Finding) => boolean): Promise<Finding> {
  const check = (await g.scene.checks('veranza')).find((c) => c.kind === kind);
  const found = check?.findings.find(match);
  if (!found) throw new Error(`no ${kind} finding matched`);
  return found;
}

const requestCount = async (g: Guard) => (await g.history.list('veranza', { kinds: ['request'] })).length;

describe('sceneHealth', () => {
  it('SH0 the seeded health check on veranza has nine findings and no pre-render check yet', async () => {
    const g = fresh();
    const checks = await g.scene.checks('veranza');
    expect(checks.map((c) => c.kind)).toEqual(['health']);
    const h = await health(g);
    expect(h.findings).toHaveLength(9);
    expect(h.sceneFileName).toBe('Veranza_Tower_A_v14.max');
    expect(h.ranAt).toBe(new Date(NOW.getTime() - 40 * 60_000).toISOString());
    expect(h.findings.filter((f) => f.group === 'missing-files')).toHaveLength(2);
    expect(h.findings.filter((f) => f.group === 'heavy-objects')).toHaveLength(2);
    expect(h.findings.some((f) => f.objectNames.includes('Tower_Core_Shell'))).toBe(true);
    expect(h.passes).toBe(false);
  });

  it('SH1 the pre-render check reads six findings, does not pass, makes no Change and adds one request entry', async () => {
    const g = fresh();
    const changes = await g.changes.list('veranza');
    const requests = await requestCount(g);
    const check = await g.scene.runCheck('veranza', 'pre-render');
    expect(check.kind).toBe('pre-render');
    expect(check.findings).toHaveLength(6);
    expect(check.passes).toBe(false);
    const problems = check.findings.filter((f) => f.severity === 'problem');
    expect(problems).toHaveLength(1);
    expect(problems[0].group).toBe('render-output');
    expect(problems[0].fix).not.toBeNull();
    expect(await g.changes.list('veranza')).toEqual(changes);
    expect(await requestCount(g)).toBe(requests + 1);
    const entry = (await g.history.list('veranza', { kinds: ['request'] }))[0];
    expect(entry.level).toBe('look');
    expect((await g.scene.checks('veranza')).map((c) => c.kind)).toEqual(['health', 'pre-render']);
  });

  it('SH2 fixing a missing texture is a relink Change; the finding follows it through approve and reverse', async () => {
    const g = fresh();
    const texture = await finding(g, 'health', (f) => f.group === 'missing-files');
    const outcome = await g.scene.fix(texture.id);
    expect(outcome.status).toBe('awaiting-decision');
    if (outcome.status !== 'awaiting-decision') return;
    const change = await g.changes.get(outcome.changeId);
    expect(change.kind).toBe('relink-paths');
    expect(change.items).toHaveLength(1);
    expect(change.items[0].before).not.toBe(change.items[0].after);
    let now = await finding(g, 'health', (f) => f.id === texture.id);
    expect(now.state).toBe('fix-waiting');
    expect(now.changeId).toBe(outcome.changeId);

    await g.decisions.approve(outcome.changeId);
    now = await finding(g, 'health', (f) => f.id === texture.id);
    expect(now.state).toBe('fixed');

    await g.decisions.reverse(outcome.changeId);
    now = await finding(g, 'health', (f) => f.id === texture.id);
    expect(now.state).toBe('open');
  });

  it('SH3 the fix on the locked Tower_Core_Shell is refused by the Locked Set and makes no Change', async () => {
    const g = fresh();
    const core = await finding(g, 'health', (f) => f.objectNames.includes('Tower_Core_Shell'));
    expect(core.fix?.extensionName).toBe('MaxOptimizer');
    const changes = await g.changes.list('veranza');
    const outcome = await g.scene.fix(core.id);
    expect(outcome.status).toBe('refused');
    if (outcome.status === 'refused') {
      expect(outcome.refusal.code).toBe('locked-set');
      expect(outcome.refusal.objectNames).toContain('Tower_Core_Shell');
    }
    expect((await finding(g, 'health', (f) => f.id === core.id)).state).toBe('open');
    expect(await g.changes.list('veranza')).toEqual(changes);
  });

  it('SH4 ignoring needs a note; once the pre-render problem is fixed or ignored the check passes', async () => {
    const g = fresh();
    const check = await g.scene.runCheck('veranza', 'pre-render');
    const problem = check.findings.find((f) => f.severity === 'problem')!;
    expect((await rejection(g.scene.ignore(problem.id, ''))).code).toBe('invalid-input');
    expect((await rejection(g.scene.ignore(problem.id, '   '))).code).toBe('invalid-input');
    const ignored = await g.scene.ignore(problem.id, 'The v13 folder is being cleared tonight.');
    expect(ignored.state).toBe('ignored');
    expect(ignored.ignoredNote).toBe('The v13 folder is being cleared tonight.');
    expect((await g.scene.checks('veranza')).find((c) => c.kind === 'pre-render')!.passes).toBe(true);

    // The other way: fix it and approve the Change.
    const g2 = fresh();
    const check2 = await g2.scene.runCheck('veranza', 'pre-render');
    const problem2 = check2.findings.find((f) => f.severity === 'problem')!;
    const outcome = await g2.scene.fix(problem2.id);
    expect(outcome.status).toBe('awaiting-decision');
    if (outcome.status !== 'awaiting-decision') return;
    expect((await g2.changes.get(outcome.changeId)).kind).toBe('render-settings');
    expect((await g2.scene.checks('veranza')).find((c) => c.kind === 'pre-render')!.passes).toBe(false);
    await g2.decisions.approve(outcome.changeId);
    expect((await g2.scene.checks('veranza')).find((c) => c.kind === 'pre-render')!.passes).toBe(true);
    // Run again: the output folder is right now, so the problem is gone.
    const again = await g2.scene.runCheck('veranza', 'pre-render');
    expect(again.findings.some((f) => f.severity === 'problem')).toBe(false);
    expect(again.passes).toBe(true);
  });

  it('SH5 a check needs an Attached Scene and 3ds Max free', async () => {
    const g = fresh();
    expect((await rejection(g.scene.runCheck('cedar', 'health'))).code).toBe('invalid-state');
    expect((await rejection(g.scene.runCheck('alder', 'health'))).code).toBe('max-unavailable');
    expect((await rejection(g.scene.runCheck('veranza', 'nothing' as never))).code).toBe('invalid-input');
    expect((await rejection(g.scene.checks('nowhere'))).code).toBe('not-found');
    await g.demo.setMaxConnection('veranza', 'dialog-waiting');
    expect((await rejection(g.scene.runCheck('veranza', 'pre-render'))).code).toBe('max-unavailable');
    expect((await g.scene.checks('veranza')).map((c) => c.kind)).toEqual(['health']);
  });

  it('SH6 with MaxOptimizer switched off the fix on the canopy louvres is refused extension-off', async () => {
    const g = fresh();
    const louvres = await finding(g, 'health', (f) => f.group === 'heavy-objects' && !f.objectNames.includes('Tower_Core_Shell'));
    await g.hub.setExtensionEnabled('maxoptimizer', false);
    const outcome = await g.scene.fix(louvres.id);
    expect(outcome.status).toBe('refused');
    if (outcome.status === 'refused') expect(outcome.refusal.code).toBe('extension-off');
    expect((await finding(g, 'health', (f) => f.id === louvres.id)).state).toBe('open');

    // Switched on, the same fix waits for a decision.
    await g.hub.setExtensionEnabled('maxoptimizer', true);
    const second = await g.scene.fix(louvres.id);
    expect(second.status).toBe('awaiting-decision');
  });

  it('SH7 a fix twice, an unknown finding, and a standards run from the enabled standards', async () => {
    const g = fresh();
    const texture = await finding(g, 'health', (f) => f.group === 'missing-files');
    await g.scene.fix(texture.id);
    expect((await rejection(g.scene.fix(texture.id))).code).toBe('invalid-state');
    expect((await rejection(g.scene.fix('nope'))).code).toBe('not-found');
    const memory = await finding(g, 'health', (f) => f.group === 'memory');
    expect((await rejection(g.scene.fix(memory.id))).code).toBe('invalid-state');

    const standards = await g.scene.runCheck('veranza', 'standards');
    expect(standards.findings.length).toBeGreaterThan(0);
    const all = await g.settings.standards();
    for (const s of all) await g.settings.setStandardEnabled(s.id, false);
    const none = await g.scene.runCheck('veranza', 'standards');
    expect(none.findings).toHaveLength(0);
    expect(none.passes).toBe(true);
  });

  it('SF1 veranza depends on fourteen files: two missing, one on a drive that is offline', async () => {
    const g = fresh();
    const deps = await g.scene.dependencies('veranza');
    expect(deps).toHaveLength(14);
    const missing = deps.filter((d) => d.state === 'missing');
    expect(missing).toHaveLength(2);
    expect(missing.every((d) => d.suggestedPath)).toBe(true);
    expect(deps.filter((d) => d.state === 'drive-offline')).toHaveLength(1);
    expect(await g.scene.dependencies('cedar')).toEqual([]);
  });

  it('SF2 relinking the two missing files waits for a decision; approve finds them, reverse loses them again', async () => {
    const g = fresh();
    const missing = (await g.scene.dependencies('veranza')).filter((d) => d.state === 'missing');
    const items = missing.map((d) => ({ id: d.id, newPath: d.suggestedPath! }));
    expect((await rejection(g.scene.relink('veranza', []))).code).toBe('invalid-input');
    expect((await rejection(g.scene.relink('veranza', [{ id: missing[0].id, newPath: ' ' }]))).code).toBe('invalid-input');
    expect((await rejection(g.scene.relink('veranza', [{ id: 'dep-none', newPath: 'x' }]))).code).toBe('not-found');

    const outcome = await g.scene.relink('veranza', items);
    expect(outcome.status).toBe('awaiting-decision');
    if (outcome.status !== 'awaiting-decision') return;
    const change = await g.changes.get(outcome.changeId);
    expect(change.kind).toBe('relink-paths');
    expect(change.items.map((i) => i.before)).toEqual(missing.map((d) => d.path));
    expect(change.items.map((i) => i.after)).toEqual(missing.map((d) => d.suggestedPath));
    const stateOf = async () => {
      const deps = await g.scene.dependencies('veranza');
      return missing.map((m) => deps.find((d) => d.id === m.id)!.state);
    };
    expect(await stateOf()).toEqual(['missing', 'missing']);

    await g.decisions.approve(outcome.changeId);
    expect(await stateOf()).toEqual(['found', 'found']);
    const found = (await g.scene.dependencies('veranza')).find((d) => d.id === missing[0].id)!;
    expect(found.path).toBe(missing[0].suggestedPath);

    await g.decisions.reverse(outcome.changeId);
    expect(await stateOf()).toEqual(['missing', 'missing']);
  });

  it('DR1 a drawing difference on a locked object; setting its state changes only that difference and no Change', async () => {
    const g = fresh();
    const drawings = await g.scene.drawings('veranza');
    expect(drawings).toHaveLength(2);
    const revD = drawings.find((d) => d.fileName === 'A-201_Rev_D.dwg')!;
    expect(revD.state).toBe('compared');
    expect(revD.differences).toHaveLength(4);
    const wall = revD.differences.find((d) => d.objectName === 'Podium_Wall_East')!;
    expect(wall.locked).toBe(true);
    expect(wall.amountText).toBe('300 mm east');

    const changes = await g.changes.list('veranza');
    const after = await g.scene.setDrawingDifferenceState(wall.id, 'noted');
    expect(after.differences.find((d) => d.id === wall.id)!.state).toBe('noted');
    const others = after.differences.filter((d) => d.id !== wall.id);
    expect(others).toEqual(revD.differences.filter((d) => d.id !== wall.id));
    expect(await g.changes.list('veranza')).toEqual(changes);

    expect((await rejection(g.scene.setDrawingDifferenceState('nope', 'noted'))).code).toBe('not-found');
    expect((await rejection(g.scene.setDrawingDifferenceState(wall.id, 'done' as never))).code).toBe('invalid-input');
    const cedar = await g.scene.drawings('cedar');
    expect(cedar).toHaveLength(1);
    expect(cedar[0].state).toBe('waits-for-probe');
    expect(cedar[0].differences).toEqual([]);
  });
});
