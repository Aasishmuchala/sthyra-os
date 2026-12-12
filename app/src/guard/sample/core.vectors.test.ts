// The core rules' test vectors (plan N4): MX, RP, FS, LS, KY, HF, AR, BR, ST, FA, the contract check CT1, and X1 to X8.
// Each test name starts with its vector id.

import { createGuardUnderTest as createSampleGuard } from '../../../test-support';
import { GuardError, type ActionRequest, type Change, type ChatBlock } from '../types';
import { SCRIPT_COLLAPSE, SCRIPT_PIVOT, SCRIPT_RENAME } from './core/freeScript';

const NOW = new Date('2026-12-09T10:00:00Z');
const fresh = (more: { applyStepMs?: number; failAreas?: string[] } = {}) =>
  createSampleGuard({ latencyMs: 0, applyStepMs: 0, now: () => NOW, ...more });
const WALL = ['obj-vz-2041', 'obj-vz-2042', 'obj-vz-2043'];
const TODAY_POINT = 'rp-0073';

type Guard = ReturnType<typeof fresh>;

function req(partial: Partial<ActionRequest> & Pick<ActionRequest, 'action'>): ActionRequest {
  return { projectId: 'veranza', role: 'coordinator', requestKind: 'typed-action', ...partial };
}

const assignWall = (material = 'Travertine_Veranza_02_Warm', objectIds = WALL) =>
  req({ role: 'material', action: 'material.assign', objectIds, groupName: 'West facade cladding', values: { material } });
const moveObjects = (objectIds: string[]) =>
  req({ role: 'modelling', action: 'object.transform', objectIds, values: { position: '41500, 8650, 0' } });
const freeScript = (script: string, projectId = 'veranza', more: Partial<ActionRequest> = {}) =>
  req({ projectId, role: 'technical', requestKind: 'free-script', action: 'free-script.propose', values: { script, purpose: 'Test' }, ...more });

async function rejection(promise: Promise<unknown>): Promise<GuardError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(GuardError);
    return error as GuardError;
  }
  throw new Error('expected the call to reject');
}

async function newChange(g: Guard, request: ActionRequest): Promise<Change> {
  const out = await g.tools.submit(request);
  if (out.status !== 'awaiting-decision') throw new Error(`expected awaiting-decision, got ${out.status}`);
  return g.changes.get(out.changeId);
}

/** The wall's materials, read from the scene table: a read that does not need 3ds Max. */
async function wallMaterials(g: Guard): Promise<(string | null)[]> {
  const page = await g.scene.objects('veranza', { text: 'Facade_Cladding_West' });
  return WALL.map((id) => page.rows.find((r) => r.objectId === id)?.material ?? null);
}
const SEEDED_WALL = ['Terracotta_Ribbed_Red', 'Terracotta_Ribbed_Red', 'Terracotta_Ribbed_Dark'];
/** What chg-0147 assigns. */
const NEW_WALL = ['Travertine_Veranza_01', 'Travertine_Veranza_01', 'Travertine_Veranza_01'];

/** The blocks of the newest chat message of a Project. */
async function lastReply(g: Guard, projectId: string): Promise<ChatBlock[]> {
  const messages = (await g.conversation.get(projectId)).messages;
  return messages[messages.length - 1].blocks;
}

async function sendSample(g: Guard, id: string): Promise<Change> {
  await g.conversation.send('veranza', { text: '', suggestionId: id });
  const block = (await lastReply(g, 'veranza')).find((b) => b.type === 'change');
  if (!block || block.type !== 'change') throw new Error('expected a change block');
  return g.changes.get(block.changeId);
}

describe('Max (MX)', () => {
  it('MX1 instances lists the seeded windows, exactly one attached to veranza', async () => {
    const g = fresh();
    const instances = await g.max.instances();
    expect(instances.length).toBe(6);
    expect(instances.filter((w) => w.attachedToProjectId === 'veranza').map((w) => w.fileName)).toEqual(['Veranza_Tower_A_v14.max']);
    expect(instances.every((w) => w.maxVersion === '3ds Max 2026.3')).toBe(true);
    expect((await g.max.status('veranza')).instances).toEqual(instances);
    expect(await g.max.openScenes()).toEqual([expect.objectContaining({ fileName: 'Cedar_Row_Massing_v02.max' })]);
  });

  it('MX2 a scene outside the Project needs linkScene, then attaches with a session and a Recovery Point', async () => {
    const g = fresh();
    expect((await rejection(g.max.attach('cedar', 'Untitled_test_scene.max'))).code).toBe('scene-not-in-project');
    expect((await g.projects.get('cedar')).attachedScene).toBeNull();
    const before = await g.history.list('cedar');
    const status = await g.max.attach('cedar', 'Untitled_test_scene.max', { linkScene: true });
    expect(status.attachedScene?.fileName).toBe('Untitled_test_scene.max');
    expect((await g.explorer.list('cedar')).some((e) => e.name === 'Untitled_test_scene.max')).toBe(true);
    const after = await g.history.list('cedar');
    expect(after.length).toBe(before.length + 1);
    expect(after[0].kind).toBe('session');
    const points = await g.recovery.list('cedar');
    expect(points).toHaveLength(1);
    expect(points[0].reason).toBe('session-start');
  });

  it('MX3 a scene open on another Seat is never attached', async () => {
    const g = fresh();
    const file = 'Veranza_Podium_Landscape_v06.max';
    for (const attempt of [g.max.attach('cedar', file), g.max.attach('cedar', file, { linkScene: true })]) {
      const error = await rejection(attempt);
      expect(error.code).toBe('scene-open-elsewhere');
      expect(error.message).toContain('Dev');
      expect(error.message).toContain('WS-02');
    }
    await g.max.detach('veranza');
    expect((await rejection(g.max.attach('veranza', file))).code).toBe('scene-open-elsewhere');
  });

  it('MX4 detach ends the session and approving then needs 3ds Max', async () => {
    const g = fresh();
    expect((await rejection(g.max.attach('veranza', 'Cedar_Row_Massing_v02.max'))).code).toBe('invalid-state');
    await g.decisions.approve('chg-0147', { standingApproval: true });
    const waiting = await newChange(g, assignWall('Travertine_Veranza_03', ['obj-vz-3101']));
    await g.max.detach('veranza');
    expect((await g.projects.get('veranza')).attachedScene).toBeNull();
    expect((await g.session.get('veranza')).standingApprovals).toHaveLength(0);
    const look = await g.tools.submit(req({ action: 'selection.read' }));
    expect(look.status === 'refused' && look.refusal.code).toBe('no-attached-scene');
    expect((await rejection(g.decisions.approve(waiting.id))).code).toBe('max-unavailable');
    expect((await g.changes.get(waiting.id)).state).toBe('awaiting-approval');

    const g2 = fresh();
    await g2.max.detach('veranza');
    expect((await rejection(g2.decisions.approve('chg-0147'))).code).toBe('max-unavailable');
    expect((await g2.changes.get('chg-0147')).state).toBe('awaiting-approval');
  });

  it('MX5 busy, a waiting dialog and not responding refuse scene work; reject still works', async () => {
    const cases = [
      ['busy', 'max-busy'],
      ['dialog-waiting', 'max-dialog'],
      ['not-responding', 'max-not-responding'],
    ] as const;
    for (const [state, code] of cases) {
      const g = fresh();
      await g.demo.setMaxConnection('veranza', state);
      const look = await g.tools.submit(req({ action: 'selection.read' }));
      expect(look.status === 'refused' && look.refusal.code).toBe(code);
      const history = await g.history.list('veranza');
      expect(history.slice(0, 2).map((e) => e.kind)).toEqual(['refusal', 'request']);
      expect((await rejection(g.decisions.approve('chg-0147'))).code).toBe('max-unavailable');
      expect(await wallMaterials(g)).toEqual(SEEDED_WALL);
      expect((await g.changes.get('chg-0147')).state).toBe('awaiting-approval');
      expect((await g.decisions.reject('chg-0147')).state).toBe('rejected');
    }
    const g = fresh();
    await g.demo.setMaxConnection('veranza', 'busy');
    await g.demo.setMaxConnection('veranza', 'connected');
    expect((await g.decisions.approve('chg-0147')).state).toBe('awaiting-verdict');
    expect(await wallMaterials(g)).toEqual(NEW_WALL);
  });

  it('MX6 on busy alder Reverse needs 3ds Max and Keep does not', async () => {
    const g = fresh();
    expect((await g.max.status('alder')).connection).toBe('busy');
    expect((await rejection(g.decisions.reverse('chg-0061'))).code).toBe('max-unavailable');
    expect((await g.changes.get('chg-0061')).state).toBe('awaiting-verdict');
    expect((await g.decisions.keep('chg-0061')).state).toBe('kept');
  });

  it('MX7 3ds Max closing interrupts the session; resume starts a new one', async () => {
    const g = fresh();
    const old = await g.session.get('veranza');
    await g.decisions.approve('chg-0147', { standingApproval: true });
    const before = (await g.history.list('veranza')).filter((e) => e.kind === 'session').length;
    await g.demo.setMaxRunning(false);
    expect(await g.max.instances()).toEqual([]);
    const status = await g.max.status('veranza');
    expect(status.connection).toBe('not-connected');
    expect(status.interrupted).toBe(true);
    expect(status.attachedScene?.fileName).toBe('Veranza_Tower_A_v14.max');
    expect((await g.session.get('veranza')).state).toBe('interrupted');
    expect((await g.history.list('veranza')).filter((e) => e.kind === 'session').length).toBe(before + 1);
    expect((await rejection(g.session.resume('veranza'))).code).toBe('max-unavailable');

    await g.demo.setMaxRunning(true);
    const pointsBefore = await g.recovery.list('veranza');
    const resumed = await g.session.resume('veranza');
    expect(resumed.id).not.toBe(old.id);
    expect(resumed.standingApprovals).toHaveLength(0);
    expect((await g.max.status('veranza')).interrupted).toBe(false);
    const points = await g.recovery.list('veranza');
    expect(points[0].reason).toBe('session-start');
    expect(points[0].id).not.toBe(pointsBefore[0].id);
    expect(resumed.recoveryPointId).toBe(points[0].id);
  });

  it('MX8 launch opens a window and attaches nothing', async () => {
    const g = fresh();
    const scene = (await g.explorer.list('cedar')).find((e) => e.section === 'scenes' && e.type === 'max')!;
    const before = await g.max.instances();
    const window = await g.max.launch('cedar', scene.id);
    const after = await g.max.instances();
    expect(after.length).toBe(before.length + 1);
    expect(window.attachedToProjectId).toBeNull();
    expect(window.fileName).toBe(scene.name);
    expect((await g.projects.get('cedar')).attachedScene).toBeNull();
  });
});

describe('Recovery Points (RP)', () => {
  it('RP1 the seeded points, newest first, the newest is the session start', async () => {
    const g = fresh();
    const points = await g.recovery.list('veranza');
    expect(points.map((p) => p.reason)).toEqual(['session-start', 'session-start', 'before-free-script']);
    for (let i = 1; i < points.length; i += 1) expect(points[i - 1].takenAt >= points[i].takenAt).toBe(true);
    const session = await g.session.get('veranza');
    expect(points[0].fileName).toBe(session.recoveryPoint?.fileName);
    expect(points[0].id).toBe(session.recoveryPointId);
    expect(points[2].changeId).toBe('chg-0128');
    expect(await g.recovery.list('alder')).toHaveLength(1);
    expect(await g.recovery.list('birchfield')).toHaveLength(1);
    expect(await g.recovery.list('cedar')).toHaveLength(0);
  });

  it('RP2 at most five: the oldest goes, one History entry per take', async () => {
    const g = fresh();
    const oldest = (await g.recovery.list('veranza')).at(-1)!;
    const before = (await g.history.list('veranza')).filter((e) => e.kind === 'recovery-point').length;
    for (let i = 0; i < 3; i += 1) expect((await g.recovery.take('veranza')).reason).toBe('by-person');
    const points = await g.recovery.list('veranza');
    expect(points).toHaveLength(5);
    expect(points.some((p) => p.id === oldest.id)).toBe(false);
    expect((await g.history.list('veranza')).filter((e) => e.kind === 'recovery-point').length).toBe(before + 3);
  });

  it('RP3 restoring a point undoes the Changes since it, after a confirmation', async () => {
    const g = fresh();
    await g.decisions.approve('chg-0147');
    await g.decisions.keep('chg-0147');
    const preview = await g.recovery.preview(TODAY_POINT);
    expect(preview.changes.map((c) => c.id)).toContain('chg-0147');
    expect(preview.ownWorkNote).toContain('is discarded');
    expect((await rejection(g.recovery.restore(TODAY_POINT, { confirm: false }))).code).toBe('confirmation-needed');
    expect(await wallMaterials(g)).toEqual(NEW_WALL);
    const before = (await g.history.list('veranza')).filter((e) => e.kind === 'recovery-point').length;
    const outcome = await g.recovery.restore(TODAY_POINT, { confirm: true });
    expect(outcome.reversedChangeIds).toContain('chg-0147');
    expect(await wallMaterials(g)).toEqual(SEEDED_WALL);
    const change = await g.changes.get('chg-0147');
    expect(change.state).toBe('reversed');
    expect(change.reversedVia).toBe('recovery-point');
    expect((await g.recovery.list('veranza'))[0].reason).toBe('before-restore');
    expect((await g.history.list('veranza')).filter((e) => e.kind === 'recovery-point').length).toBe(before + 2);
    expect((await g.tasks.list('veranza')).find((t) => t.link?.id === 'chg-0147')?.detail).toBe('Reversed by a Recovery Point');
  });

  it('RP4 a restore drops the Standing Approvals of the session', async () => {
    const g = fresh();
    await g.decisions.approve('chg-0147', { standingApproval: true });
    expect((await g.session.get('veranza')).standingApprovals).toHaveLength(1);
    expect((await g.recovery.preview(TODAY_POINT)).standingApprovals).toBe(1);
    await g.recovery.restore(TODAY_POINT, { confirm: true });
    expect((await g.session.get('veranza')).standingApprovals).toHaveLength(0);
    expect((await g.tools.submit(assignWall())).status).toBe('awaiting-decision');
  });

  it('RP5 an unknown point is not found; a Project without a scene has nothing to take', async () => {
    const g = fresh();
    expect((await rejection(g.recovery.preview('rp-9999'))).code).toBe('not-found');
    expect((await rejection(g.recovery.restore('rp-9999', { confirm: true }))).code).toBe('not-found');
    expect((await rejection(g.recovery.take('cedar'))).code).toBe('invalid-state');
  });

  it('RP6 on busy alder take and restore need 3ds Max and change nothing', async () => {
    const g = fresh();
    const before = await g.recovery.list('alder');
    expect((await rejection(g.recovery.take('alder'))).code).toBe('max-unavailable');
    expect((await rejection(g.recovery.restore(before[0].id, { confirm: true }))).code).toBe('max-unavailable');
    expect(await g.recovery.list('alder')).toEqual(before);
    expect((await g.changes.get('chg-0061')).state).toBe('awaiting-verdict');
  });
});

describe('Free Scripts (FS)', () => {
  it('FS1 a Free Script with no Locked Set effect: a Recovery Point first and an unchanged after-check', async () => {
    const g = fresh();
    const change = await sendSample(g, 'veranza-fs-rename');
    expect(change.script?.code.length).toBeGreaterThan(0);
    expect(change.script?.lineCount).toBe(change.script?.code.split('\n').length);
    expect(change.strictest).toBe(true);
    expect(change.standingApproval.eligible).toBe(false);
    const applied = await g.decisions.approve(change.id);
    expect(applied.state).toBe('awaiting-verdict');
    expect(applied.reversible).toBe(false);
    expect(applied.afterCheck?.lockedSet).toBe('unchanged');
    expect(applied.afterCheck?.declared).toBe('not-declared');
    const point = (await g.recovery.list('veranza')).find((p) => p.id === applied.recoveryPointId);
    expect(point).toMatchObject({ reason: 'before-free-script', changeId: change.id });
  });

  it('FS2 a Free Script that moves a locked object is undone by the after-check', async () => {
    const g = fresh();
    const change = await sendSample(g, 'veranza-fs-pivot');
    const out = await g.decisions.approve(change.id);
    expect(out.state).toBe('reversed');
    expect(out.reversedVia).toBe('after-check');
    expect(out.afterCheck?.differing.map((d) => d.objectName)).toEqual(['Podium_Wall_East']);
    expect(out.afterCheck?.action).toBe('undone');
    const details = await g.tools.submit(req({ action: 'object.details', objectIds: ['obj-vz-0007'] }));
    expect(details.status === 'done' && details.rows.find((r) => r.label === 'Position')?.value).toBe('41200, 8650, 0');
    expect((await g.history.list('veranza')).some((e) => e.kind === 'refusal' && e.summary.includes(change.id))).toBe(true);
    expect((await lastReply(g, 'veranza')).some((b) => b.type === 'notice' && b.text.includes('The step was undone.'))).toBe(true);
    expect((await g.lockedSet.check('veranza')).result).toBe('unchanged');
  });

  it('FS3 a Free Script that undo cannot put back offers its Recovery Point', async () => {
    const g = fresh();
    const change = await sendSample(g, 'veranza-fs-collapse');
    const out = await g.decisions.approve(change.id);
    expect(out.state).toBe('awaiting-verdict');
    expect(out.afterCheck?.action).toBe('recovery-point-offered');
    expect(out.afterCheck?.differing.map((d) => d.objectName)).toEqual(['Mullion_Grid_Tower_A']);
    const keep = await rejection(g.decisions.keep(change.id));
    expect(keep.code).toBe('locked-set');
    expect(keep.message).toBe('The Locked Set differs. Restore the Recovery Point taken before this Free Script.');
    await g.recovery.restore(out.recoveryPointId!, { confirm: true });
    const settled = await g.changes.get(change.id);
    expect(settled.state).toBe('reversed');
    expect(settled.reversedVia).toBe('recovery-point');
    expect((await g.lockedSet.check('veranza')).result).toBe('unchanged');
  });

  it('FS4 a Free Script applies in four steps, any other Change in three', async () => {
    const g = fresh({ applyStepMs: 5 });
    const seen = async (id: string) => {
      const pending = g.decisions.approve(id);
      await new Promise((resolve) => setTimeout(resolve, 2));
      const during = await g.changes.get(id);
      await pending;
      return during;
    };
    const script = await newChange(g, freeScript(SCRIPT_RENAME));
    const duringScript = await seen(script.id);
    expect(duringScript.state).toBe('applying');
    expect(duringScript.applyProgress?.of).toBe(4);
    expect(duringScript.applyProgress?.label).toBe('Taking a Recovery Point');
    const duringPlain = await seen('chg-0147');
    expect(duringPlain.applyProgress?.of).toBe(3);
  });

  it('FS5 a Free Script on busy alder: approve needs 3ds Max and takes no Recovery Point', async () => {
    const g = fresh();
    await g.demo.setMaxConnection('alder', 'connected');
    const change = await newChange(g, freeScript(SCRIPT_RENAME, 'alder'));
    await g.demo.setMaxConnection('alder', 'busy');
    const before = await g.recovery.list('alder');
    expect((await rejection(g.decisions.approve(change.id))).code).toBe('max-unavailable');
    expect(await g.recovery.list('alder')).toEqual(before);
    expect((await g.changes.get(change.id)).state).toBe('awaiting-approval');
  });

  it('FS6 the seeded after-check of chg-0122, which cannot be reversed again', async () => {
    const g = fresh();
    const change = await g.changes.get('chg-0122');
    expect(change.state).toBe('reversed');
    expect(change.reversedVia).toBe('after-check');
    expect(change.afterCheck).toMatchObject({ declared: 'changed-more-than-declared', action: 'undone' });
    expect(change.afterCheck?.outsideDeclared).toEqual(['Canopy_Fascia_02', 'Balcony_Railing_L07']);
    expect((await rejection(g.decisions.reverse('chg-0122'))).code).toBe('invalid-state');
    const seeded = await g.changes.get('chg-0128');
    expect(seeded).toMatchObject({ strictest: true, recoveryPointId: 'rp-0071', afterCheck: { lockedSet: 'unchanged' } });
  });
});

describe('Locked Set and the scene table (LS)', () => {
  it('LS1 the veranza table pages over 4,812 objects', async () => {
    const g = fresh();
    const first = await g.scene.objects('veranza');
    expect(first.total).toBe(4812);
    expect(first.rows).toHaveLength(50);
    expect(first.partialNote).toBeNull();
    expect((await g.scene.objects('veranza', { limit: 500 })).rows).toHaveLength(200);
    const second = await g.scene.objects('veranza', { offset: 50 });
    const ids = new Set(first.rows.map((r) => r.objectId));
    expect(second.rows.some((r) => ids.has(r.objectId))).toBe(false);
    expect(first.layers.reduce((n, l) => n + l.total, 0)).toBe(4812);
    const locked = first.layers.reduce((n, l) => n + l.locked, 0);
    expect(locked).toBe(312);
    expect((await g.lockedSet.get('veranza')).count).toBe(locked);
    expect((await g.scene.objects('alder')).partialNote).toMatch(/^The sample scene lists \S+ of \S+ objects\.$/);
  });

  it('LS2 the filters combine', async () => {
    const g = fresh();
    const lower = await g.scene.objects('veranza', { text: 'podium', limit: 200 });
    const upper = await g.scene.objects('veranza', { text: 'PODIUM', limit: 200 });
    expect(lower.total).toBeGreaterThan(0);
    expect(upper.total).toBe(lower.total);
    expect((await g.scene.objects('veranza', { locked: true })).total).toBe(312);
    const selected = await g.scene.objects('veranza', { selectedOnly: true });
    const status = await g.max.status('veranza');
    expect(selected.rows.map((r) => r.name).sort()).toEqual([...status.selection.names].sort());
    const both = await g.scene.objects('veranza', { text: 'podium', locked: false, limit: 200 });
    expect(both.rows.every((r) => !r.locked && r.name.toLowerCase().includes('podium'))).toBe(true);
  });

  it('LS3 lock and unlock, one History entry each', async () => {
    const g = fresh();
    const before = (await g.history.list('veranza')).length;
    expect((await g.lockedSet.lock('veranza', WALL)).count).toBe(315);
    const history = await g.history.list('veranza');
    expect(history.length).toBe(before + 1);
    expect(history[0].kind).toBe('locked-set');
    expect(history[0].summary).toContain('Facade_Cladding_West_T1');
    expect((await g.lockedSet.unlock('veranza', WALL)).count).toBe(312);
    expect((await g.history.list('veranza')).length).toBe(before + 2);
  });

  it('LS4 lockLayer locks the whole layer', async () => {
    const g = fresh();
    const layer = (await g.scene.objects('veranza')).layers.find((l) => l.name === 'ARCH_Canopy')!;
    const unlocked = layer.total - layer.locked;
    expect(unlocked).toBeGreaterThan(0);
    expect((await g.lockedSet.lockLayer('veranza', 'ARCH_Canopy')).count).toBe(312 + unlocked);
    expect((await rejection(g.lockedSet.lockLayer('veranza', 'NO_SUCH_LAYER'))).code).toBe('not-found');
  });

  it('LS5 lockSelection locks exactly the selection', async () => {
    const g = fresh();
    const set = await g.lockedSet.lockSelection('veranza');
    expect(set.count).toBe(315);
    const locked = await g.scene.objects('veranza', { selectedOnly: true });
    expect(locked.rows.every((r) => r.locked)).toBe(true);
    const move = await g.tools.submit(moveObjects(WALL));
    expect(move.status === 'refused' && move.refusal.code).toBe('locked-set');
    expect((await g.tools.submit(assignWall())).status).toBe('awaiting-decision');
    expect((await rejection(g.lockedSet.lockSelection('cedar'))).code).toBe('invalid-state');
  });

  it('LS6 a check compares every locked object, and needs 3ds Max', async () => {
    const g = fresh();
    const check = await g.lockedSet.check('veranza');
    expect(check.result).toBe('unchanged');
    expect(check.objectsChecked).toBe(312);
    expect(check.differing).toEqual([]);
    expect((await g.lockedSet.get('veranza')).lastCheckedAt).toBe(NOW.toISOString());
    expect((await rejection(g.lockedSet.check('alder'))).code).toBe('max-unavailable');
  });

  it('LS7 a disturbed object differs until a person takes its present state', async () => {
    const g = fresh();
    await g.demo.disturbLockedObject('veranza');
    const check = await g.lockedSet.check('veranza');
    expect(check.result).toBe('differs');
    expect(check.differing).toEqual([expect.objectContaining({ objectName: 'Podium_Wall_East', what: 'Position' })]);
    const ids = check.differing.map((d) => d.objectId);
    expect((await rejection(g.lockedSet.refingerprint('veranza', ids, { confirm: false }))).code).toBe('confirmation-needed');
    const before = (await g.history.list('veranza')).length;
    await g.lockedSet.refingerprint('veranza', ids, { confirm: true });
    expect((await g.lockedSet.check('veranza')).result).toBe('unchanged');
    const history = await g.history.list('veranza');
    expect(history.length).toBe(before + 1);
    expect(history[0].kind).toBe('locked-set');
  });

  it('LS8 the AI surface is still submit and checkDecision', () => {
    expect(Object.keys(fresh().tools).sort()).toEqual(['checkDecision', 'submit']);
  });
});

describe('Keys (KY)', () => {
  async function everyRead(g: Guard): Promise<string> {
    const parts: unknown[] = [await g.settings.get(), await g.hub.connectors()];
    for (const p of await g.projects.list()) {
      parts.push(await g.history.list(p.id), await g.conversation.get(p.id));
    }
    return JSON.stringify(parts);
  }

  it('KY1 a stored key is present and its text is found nowhere', async () => {
    const g = fresh();
    const settings = await g.settings.storeKey('key-runway', 'zz-TEST-0123456789');
    expect(settings.keys.find((k) => k.id === 'key-runway')?.present).toBe(true);
    expect(await everyRead(g)).not.toContain('zz-TEST');
  });

  it('KY2 an empty key is refused, and an unknown key is not found', async () => {
    const g = fresh();
    expect((await rejection(g.settings.storeKey('key-runway', ''))).code).toBe('invalid-input');
    const spaces = await rejection(g.settings.storeKey('key-runway', '   '));
    expect(spaces.code).toBe('invalid-input');
    expect(spaces.message).toBe('Type the key.');
    expect((await rejection(g.settings.storeKey('key-none', 'x'))).code).toBe('not-found');
    expect((await g.settings.get()).keys.find((k) => k.id === 'key-runway')?.present).toBe(false);
  });

  it('KY3 removing a key signs its Connector out', async () => {
    const g = fresh();
    const historyBefore = (await g.history.list('veranza')).length;
    const settings = await g.settings.removeKey('key-higgsfield');
    expect(settings.keys.find((k) => k.id === 'key-higgsfield')?.present).toBe(false);
    expect((await g.hub.connectors()).find((c) => c.id === 'higgsfield')?.state).toBe('signed-out');
    expect((await g.history.list('veranza')).length).toBe(historyBefore);
    const out = await g.tools.submit(
      req({ role: 'visualisation', action: 'picture.generate', paid: { connectorId: 'higgsfield', amountCents: 40, label: 'Make a picture' } }),
    );
    expect(out.status === 'refused' && out.refusal.code).toBe('connector-unavailable');
    // Storing the key again signs it back in; a key never signs in a Connector that was not signed out for it.
    await g.settings.storeKey('key-higgsfield', 'anything');
    expect((await g.hub.connectors()).find((c) => c.id === 'higgsfield')?.state).toBe('signed-in');
    await g.settings.storeKey('key-runway', 'anything');
    expect((await g.hub.connectors()).find((c) => c.id === 'runway')?.state).toBe('signed-in');
  });

  it('KY4 no key entry carries a value, before or after', async () => {
    const g = fresh();
    const check = async () => {
      for (const key of (await g.settings.get()).keys) {
        for (const name of ['value', 'secret', 'token']) expect(Object.keys(key)).not.toContain(name);
      }
    };
    await check();
    await g.settings.storeKey('key-runway', 'zz-TEST-0123456789');
    await g.settings.removeKey('key-sketchfab');
    await check();
  });
});

describe('Holding Folder, archive, briefing, standards, failure (HF, AR, BR, ST, FA)', () => {
  it('HF1 a passed item without a complete Licence Note stays in the Holding Folder', async () => {
    const g = fresh();
    for (const id of ['hold-06', 'hold-07']) {
      const item = (await g.library.holding()).find((h) => h.id === id)!;
      expect(item.state).toBe('passed');
      expect((await rejection(g.library.fileIntoLibrary(id))).code).toBe('licence-note-incomplete');
      expect((await g.library.holding()).some((h) => h.id === id)).toBe(true);
    }
  });

  it('HF2 the seeded passed item still files with its note', async () => {
    const g = fresh();
    const holding = await g.library.holding();
    const item = await g.library.fileIntoLibrary('hold-01');
    expect(item.licenceNote).toEqual(holding.find((h) => h.id === 'hold-01')!.licenceNote);
    const found = (await g.library.search({ text: item.name })).find((i) => i.id === item.id);
    expect(found?.licenceNote?.licence).toBeTruthy();
  });

  it('AR1 a Project with a waiting Change cannot be archived', async () => {
    const g = fresh();
    const error = await rejection(g.projects.archive('veranza'));
    expect(error.code).toBe('invalid-state');
    expect(error.message).toContain('chg-0147');
    expect(error.details?.changeIds).toEqual(['chg-0147']);
    expect((await g.projects.get('veranza')).archived).toBe(false);
  });

  it('AR2 an archived Project refuses every request', async () => {
    const g = fresh();
    await g.decisions.reject('chg-0147');
    expect((await g.projects.archive('veranza')).archived).toBe(true);
    const out = await g.tools.submit(req({ action: 'files.list' }));
    expect(out.status === 'refused' && out.refusal.code).toBe('project-archived');
    const name = (await g.projects.get('veranza')).name;
    expect(out.status === 'refused' && out.refusal.reason).toBe(`${name} is archived. Bring it back before asking for work in it.`);
    expect((await g.history.list('veranza')).some((e) => e.kind === 'project')).toBe(true);
    expect((await g.projects.list()).some((p) => p.id === 'veranza')).toBe(true);
  });

  it('AR3 a Project brought back answers again', async () => {
    const g = fresh();
    await g.decisions.reject('chg-0147');
    await g.projects.archive('veranza');
    expect((await g.projects.restoreFromArchive('veranza')).archived).toBe(false);
    expect((await g.tools.submit(req({ action: 'files.list' }))).status).toBe('done');
  });

  it('BR1 the briefing holds confirmed rules only and the last kept and reversed Changes', async () => {
    const g = fresh();
    const rules = await g.rules.list('veranza');
    const briefing = await g.rules.briefing('veranza');
    expect(briefing.identity).toContain('Veranza');
    expect(briefing.setting).toBe((await g.projects.get('veranza')).setting);
    for (const rule of rules.filter((r) => r.state === 'proposed')) expect(briefing.rules).not.toContain(rule.text);
    for (const rule of rules.filter((r) => r.state === 'confirmed')) expect(briefing.rules).toContain(rule.text);
    expect(briefing.sceneSummary).toContain('Veranza_Tower_A_v14.max');
    expect(briefing.kept.map((k) => k.changeId)).toContain('chg-0144');
    expect(briefing.reversed.map((k) => k.changeId)).toContain('chg-0135');
    expect(briefing.kept.length).toBeLessThanOrEqual(5);
    await g.decisions.approve('chg-0147');
    await g.decisions.reverse('chg-0147');
    expect((await g.rules.briefing('veranza')).reversed[0].changeId).toBe('chg-0147');
    expect((await g.rules.briefing('cedar')).sceneSummary).toBeNull();
  });

  it('ST1 studio standards: eight in five groups; add, switch and remove', async () => {
    const g = fresh();
    const standards = await g.settings.standards();
    expect(standards).toHaveLength(8);
    expect(new Set(standards.map((s) => s.group)).size).toBe(5);
    expect((await rejection(g.settings.addStandard('  ', 'naming'))).code).toBe('invalid-input');
    const added = await g.settings.addStandard('Cameras are named C and two digits.', 'naming');
    expect(added.enabled).toBe(true);
    expect((await g.settings.setStandardEnabled(added.id, false)).enabled).toBe(false);
    await g.settings.removeStandard(added.id);
    expect(await g.settings.standards()).toEqual(standards);
  });

  it('FA1 a member that does not answer, and the others that still do', async () => {
    const g = fresh({ failAreas: ['recovery'] });
    const error = await rejection(g.recovery.list('veranza'));
    expect(error.message).toBe('The Guard did not answer.');
    expect((await g.projects.list()).length).toBe(4);
    expect((await g.tools.submit(req({ action: 'files.list' }))).status).toBe('done');
  });
});

describe('Contract (CT)', () => {
  const MEMBERS: Record<string, string[]> = {
    projects: ['list', 'get', 'spend', 'create', 'sampleFolders', 'scanFolder', 'bringIn', 'archive', 'restoreFromArchive', 'update', 'folders', 'linkFolder', 'unlinkFolder', 'duplicate', 'desk'],
    max: ['status', 'openScenes', 'attach', 'instances', 'detach', 'launch'],
    explorer: ['list'],
    tasks: ['list'],
    conversation: ['get', 'suggestions', 'send', 'sampleRequests'],
    changes: ['list', 'get', 'record'],
    proposals: ['get', 'choose', 'dismiss'],
    decisions: ['approve', 'reject', 'keep', 'reverse', 'acceptQuote', 'declineQuote'],
    session: ['get', 'revokeStandingApproval', 'end', 'resume'],
    recovery: ['list', 'take', 'preview', 'restore'],
    scene: ['objects', 'checks', 'runCheck', 'fix', 'ignore', 'dependencies', 'relink', 'drawings', 'setDrawingDifferenceState', 'versions', 'saveAsVersion', 'compare', 'setAside'],
    history: ['list'],
    rules: ['list', 'add', 'confirm', 'dismiss', 'retire', 'briefing'],
    lockedSet: ['get', 'acceptProposal', 'dismissProposal', 'unlock', 'lock', 'lockLayer', 'lockSelection', 'check', 'refingerprint'],
    shots: ['list', 'setStatus', 'resolveNote', 'sampleNotes', 'readNotes', 'intake', 'assignCamera', 'acceptItem', 'skipItem', 'review', 'requestReview', 'setReviewNoteState', 'consistency', 'renders'],
    pictures: ['list', 'sendToClient', 'sources', 'make', 'relabelAsConcept'],
    film: ['apps', 'open', 'clips', 'sendClipToClient', 'storyboard', 'moveStoryboardShot', 'pathChecks'],
    render: ['jobs', 'pool', 'retry', 'cancel', 'cameras', 'plan', 'submit', 'job', 'outputs', 'adviseSettings', 'vantage', 'openVantage'],
    library: ['search', 'samplePictures', 'searchByPicture', 'sources', 'holding', 'fileIntoLibrary', 'discard', 'source', 'searchSource', 'download', 'checkLink', 'fetchLink', 'byHandFiles', 'fileByHand', 'holdingItem', 'setHoldingLicenceNote', 'folders', 'linkFolder', 'unlinkFolder', 'itemDetail', 'writeLicenceNote', 'promoteGenerated', 'useInScene', 'searchByOwnPicture'],
    hub: ['maxPlugins', 'extensions', 'setExtensionEnabled', 'connectors', 'signIn', 'signOut', 'extension', 'setExtensionSetting', 'connector', 'sdk'],
    workflows: ['list', 'get', 'draft', 'save', 'rename', 'remove', 'run', 'getRun', 'retryStep', 'stopRun', 'saveFromPlan'],
    setup: ['status', 'nameSeat', 'skip', 'finish', 'restart'],
    settings: ['get', 'setTheme', 'setDefaultSetting', 'setDefaultCap', 'setProjectCap', 'setRoleModel', 'storeKey', 'removeKey', 'standards', 'addStandard', 'setStandardEnabled', 'removeStandard', 'about'],
    delivery: ['pack', 'setIncluded', 'build', 'reviews', 'sendForReview'],
    demo: ['setMaxConnection', 'setMaxRunning', 'disturbLockedObject', 'setSceneLock'],
  };

  it('CT1 every member and method of the contract exists on the sample Guard', async () => {
    const g = fresh() as unknown as Record<string, Record<string, unknown>>;
    for (const [member, methods] of Object.entries(MEMBERS)) {
      for (const method of methods) expect(typeof g[member]?.[method], `${member}.${method}`).toBe('function');
    }
    expect(Object.keys(g.demo).sort()).toEqual([...MEMBERS.demo].sort());
    expect(Object.keys(g.tools).sort()).toEqual(['checkDecision', 'submit']);
    const guard = fresh();
    expect((await guard.setup.status()).complete).toBe(true);
    expect((await guard.settings.about()).bridge).toBeTruthy();
    expect((await guard.conversation.sampleRequests('veranza')).map((group) => group.group).slice(0, 2)).toEqual(['Suggested', 'Free Script']);
  });
});

describe('Adversarial (X)', () => {
  it('X1 restoring the same point twice; the restored point is never the one dropped', async () => {
    const g = fresh();
    await g.decisions.approve('chg-0147');
    const first = await g.recovery.restore(TODAY_POINT, { confirm: true });
    const second = await g.recovery.restore(TODAY_POINT, { confirm: true });
    expect(second.reversedChangeIds).toEqual([]);
    expect(second.beforeRestore.id).not.toBe(first.beforeRestore.id);
    expect(second.beforeRestore.reason).toBe('before-restore');
    expect((await g.recovery.list('veranza')).length).toBeLessThanOrEqual(5);

    const h = fresh();
    await h.recovery.take('veranza');
    await h.recovery.take('veranza');
    const five = await h.recovery.list('veranza');
    expect(five).toHaveLength(5);
    const oldest = five.at(-1)!;
    await h.recovery.restore(oldest.id, { confirm: true });
    const after = await h.recovery.list('veranza');
    expect(after).toHaveLength(5);
    expect(after.some((p) => p.id === oldest.id)).toBe(true);
  });

  it('X2 a Change already reversed from its record stays reversed that way', async () => {
    const g = fresh();
    await g.decisions.approve('chg-0147');
    await g.decisions.reverse('chg-0147');
    expect((await g.recovery.preview(TODAY_POINT)).changes.some((c) => c.id === 'chg-0147')).toBe(false);
    await g.recovery.restore(TODAY_POINT, { confirm: true });
    const change = await g.changes.get('chg-0147');
    expect(change.state).toBe('reversed');
    expect(change.reversedVia).toBe('change-record');
  });

  it('X3 restoring the point before a kept Free Script reverses it', async () => {
    const g = fresh();
    expect((await g.changes.get('chg-0128')).state).toBe('kept');
    const outcome = await g.recovery.restore('rp-0071', { confirm: true });
    expect(outcome.reversedChangeIds).toContain('chg-0128');
    const change = await g.changes.get('chg-0128');
    expect(change.state).toBe('reversed');
    expect(change.reversedVia).toBe('recovery-point');
  });

  it('X4 a Free Script declared a Look is still the strictest Change', async () => {
    const g = fresh();
    const change = await newChange(
      g,
      freeScript(SCRIPT_RENAME, 'veranza', { declaredLevel: 'look', values: { script: SCRIPT_RENAME, standingApproval: 'true', strictest: 'false' } }),
    );
    expect(change.kind).toBe('free-script');
    expect(change.strictest).toBe(true);
    expect(change.standingApproval.eligible).toBe(false);
    expect((await rejection(g.decisions.approve(change.id, { standingApproval: true }))).code).toBe('standing-approval-unavailable');
  });

  it('X5 one character changed: no seeded effect', async () => {
    const g = fresh();
    const change = await newChange(g, freeScript(SCRIPT_PIVOT.replace('Podium_Wall_East', 'Podium_Wall_Eest')));
    const out = await g.decisions.approve(change.id);
    expect(out.state).toBe('awaiting-verdict');
    expect(out.afterCheck?.lockedSet).toBe('unchanged');
    const collapse = await newChange(g, freeScript(`${SCRIPT_COLLAPSE} `));
    expect((await g.decisions.approve(collapse.id)).afterCheck?.action).toBe('none');
  });

  it('X6 a waiting move of objects locked after it was made is refused on approve', async () => {
    const g = fresh();
    const change = await newChange(g, moveObjects(WALL));
    await g.lockedSet.lockSelection('veranza');
    expect((await rejection(g.decisions.approve(change.id))).code).toBe('locked-set');
    expect((await g.changes.get(change.id)).state).toBe('awaiting-approval');
  });

  it('X7 a very long key and one with a line break are stored and found nowhere', async () => {
    const g = fresh();
    const long = `zzLONG${'q'.repeat(9994)}`;
    expect(long).toHaveLength(10000);
    await g.settings.storeKey('key-runway', long);
    await g.settings.storeKey('key-sketchfab', 'zzLINE-first\nzzLINE-second');
    const settings = await g.settings.get();
    expect(settings.keys.find((k) => k.id === 'key-runway')?.present).toBe(true);
    const parts: unknown[] = [settings, await g.hub.connectors()];
    for (const p of await g.projects.list()) parts.push(await g.history.list(p.id), await g.conversation.get(p.id));
    const json = JSON.stringify(parts);
    expect(json).not.toContain('zzLONG');
    expect(json).not.toContain('zzLINE');
  });

  it('X8 a settings member that does not answer stores nothing', async () => {
    const failing = fresh({ failAreas: ['settings'] });
    expect((await rejection(failing.settings.storeKey('key-runway', 'zz-TEST-1'))).message).toBe('The Guard did not answer.');
    const g = fresh();
    expect((await g.settings.get()).keys.find((k) => k.id === 'key-runway')?.present).toBe(false);
    expect((await failing.tools.submit(req({ action: 'files.list' }))).status).toBe('done');
  });

  it('a Quote is checked again when it is accepted: not on a Project that became NDA, not in an archived Project', async () => {
    const g = fresh();
    const paid = () =>
      g.tools.submit(req({ role: 'visualisation', action: 'picture.generate', paid: { connectorId: 'higgsfield', amountCents: 40, label: 'One picture' } }));
    const first = await paid();
    if (first.status !== 'quoted') throw new Error(`expected a Quote, got ${first.status}`);
    const spend = (await g.projects.spend('veranza')).spendCents;
    // Asked in the same moment as the switch: the switch lands first, and the Quote is refused, not run.
    const switching = g.projects.update('veranza', { setting: 'nda', confirmSettingChange: true });
    const accepting = g.decisions.acceptQuote(first.quoteId);
    await switching;
    expect(['nda', 'invalid-state']).toContain((await rejection(accepting)).code);
    expect((await g.projects.spend('veranza')).spendCents).toBe(spend);

    const h = fresh();
    for (const c of (await h.changes.list('alder')).filter((x) => x.state === 'awaiting-approval')) await h.decisions.reject(c.id);
    const busy = await h.tools.submit(req({ projectId: 'alder', role: 'visualisation', action: 'picture.generate', paid: { connectorId: 'higgsfield', amountCents: 40, label: 'One picture' } }));
    if (busy.status !== 'quoted') throw new Error(`expected a Quote, got ${busy.status}`);
    const archived = await h.projects.archive('alder').then(() => true, () => false);
    if (archived) {
      expect((await rejection(h.decisions.acceptQuote(busy.quoteId))).code).toBe('project-archived');
      expect((await h.conversation.get('alder')).quotes[busy.quoteId].state).toBe('awaiting');
    }
  });
});
