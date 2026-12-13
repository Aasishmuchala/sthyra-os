// The second review's vectors (task G1): rule defects found by an independent review of the sample Guard.
// Grouped by the review's item (B1 to B4, S1 to S10, O1, M1 to M3). Each test name starts with its vector id.

import { createGuardUnderTest as createSampleGuard, itLocal } from '../../../test-support';
import { GuardError, type ActionRequest, type Change, type RequestOutcome } from '../types';
import { SCRIPT_COLLAPSE } from './core/freeScript';

const NOW = new Date('2026-12-09T10:00:00Z');
const fresh = (applyStepMs = 0) => createSampleGuard({ latencyMs: 0, applyStepMs, now: () => NOW });
/** A clock that moves on one millisecond every time it is read. */
const ticking = (applyStepMs = 0) => {
  let t = NOW.getTime();
  return createSampleGuard({ latencyMs: 0, applyStepMs, now: () => new Date(t++) });
};

const WALL = ['obj-vz-2041', 'obj-vz-2042', 'obj-vz-2043'];
const PODIUM = 'obj-vz-0007'; // Podium_Wall_East, locked
const MULLIONS = 'obj-vz-0071'; // Mullion_Grid_Tower_A, locked
const CRANE = 'obj-vz-5120'; // Site_Crane_Temp, not locked
const TODAY_POINT = 'rp-0073';

type Guard = ReturnType<typeof fresh>;

function req(partial: Partial<ActionRequest> & Pick<ActionRequest, 'action'>): ActionRequest {
  return { projectId: 'veranza', role: 'coordinator', requestKind: 'typed-action', ...partial };
}

const setProperty = (property: string, value: string, objectIds: string[]) =>
  req({ role: 'modelling', action: 'property.set', objectIds, values: { property, value } });
const moveCrane = () => req({ role: 'modelling', action: 'object.transform', objectIds: [CRANE], values: { position: '12500, 30500, 0' } });
const assignWall = (material = 'Travertine_Veranza_02_Warm') =>
  req({ role: 'material', action: 'material.assign', objectIds: WALL, groupName: 'West facade cladding', values: { material } });
const collapse = () =>
  req({ role: 'technical', requestKind: 'free-script', action: 'free-script.propose', values: { script: SCRIPT_COLLAPSE, purpose: 'Test' } });
const picture = (projectId: string, connectorId: string, amountCents = 60, more: Partial<ActionRequest> = {}) =>
  req({ projectId, role: 'visualisation', action: 'picture.generate', paid: { connectorId, amountCents, label: 'Make a picture' }, ...more });

async function rejection(promise: Promise<unknown>): Promise<GuardError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(GuardError);
    return error as GuardError;
  }
  throw new Error('expected the call to reject');
}

function refusalCode(out: RequestOutcome): string {
  return out.status === 'refused' ? out.refusal.code : `not refused: ${out.status}`;
}

async function newChange(g: Guard, request: ActionRequest): Promise<Change> {
  const out = await g.tools.submit(request);
  if (out.status !== 'awaiting-decision') throw new Error(`expected awaiting-decision, got ${JSON.stringify(out)}`);
  return g.changes.get(out.changeId);
}

async function prop(g: Guard, objectId: string, property: string): Promise<string | undefined> {
  const out = await g.tools.submit(req({ action: 'object.details', objectIds: [objectId] }));
  if (out.status !== 'done') throw new Error(`expected done, got ${out.status}`);
  return out.rows.find((r) => r.label === property)?.value;
}

/** Waits until the Change is being applied. */
async function whenApplying(g: Guard, changeId: string): Promise<void> {
  for (let i = 0; i < 200; i += 1) {
    if ((await g.changes.get(changeId)).state === 'applying') return;
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  throw new Error(`${changeId} never started applying`);
}

/** Settles every unsettled seeded Change of Veranza, so it can be archived. */
async function settleVeranza(g: Guard): Promise<void> {
  await g.decisions.reject('chg-0147');
}

describe('B1 · the AI side cannot move, reshape or set aside a locked object', () => {
  it('RV1 property.set naming Vertices on a locked object is refused and nothing differs', async () => {
    const g = fresh();
    const out = await g.tools.submit(setProperty('Vertices', '12', [MULLIONS]));
    expect(refusalCode(out)).toBe('locked-set');
    expect((await g.lockedSet.check('veranza')).result).toBe('unchanged');
  });

  it('RV2 property.set naming Pivot on a locked object is refused, in any spelling', async () => {
    const g = fresh();
    expect(refusalCode(await g.tools.submit(setProperty('Pivot', '0, 0, 0', [PODIUM])))).toBe('locked-set');
    expect(refusalCode(await g.tools.submit(setProperty(' position ', '1, 2, 3', [PODIUM])))).toBe('locked-set');
    expect((await g.lockedSet.check('veranza')).result).toBe('unchanged');
  });

  it('RV3 a render settings change that names objects is refused, whatever property it writes', async () => {
    const g = fresh();
    for (const values of [
      { property: 'Position', value: '1, 2, 3' },
      { property: 'Layer', value: 'Sthyra_Set_Aside' },
      { property: 'Exposure', value: '2' },
    ]) {
      const out = await g.tools.submit(req({ role: 'rendering', action: 'render-settings.change', objectIds: [PODIUM], values }));
      expect(out.status, values.property).toBe('refused');
    }
    expect((await g.lockedSet.check('veranza')).result).toBe('unchanged');
    expect(await g.scene.setAside('veranza')).toEqual(await fresh().scene.setAside('veranza'));
  });

  it('RV4 a request kind outside the three known ones is refused as an unknown action', async () => {
    const g = fresh();
    const bogus = { ...setProperty('Material', 'X', [CRANE]), requestKind: 'bogus' } as unknown as ActionRequest;
    expect(refusalCode(await g.tools.submit(bogus))).toBe('unknown-action');
  });

  it('RV5 an Extension Command that writes a named property takes the strictest kind and is refused on a locked object', async () => {
    const g = fresh();
    const out = await g.tools.submit(
      req({ role: 'lighting', requestKind: 'extension-command', action: 'maxgaffer.match-camera', objectIds: [PODIUM], values: { property: 'Position', value: '1, 2, 3' } }),
    );
    expect(refusalCode(out)).toBe('locked-set');
    // The same on an object that is not locked is a move, not a plain value.
    const crane = await newChange(
      g,
      req({ role: 'lighting', requestKind: 'extension-command', action: 'maxgaffer.match-camera', objectIds: [CRANE], values: { property: 'Position', value: '1, 2, 3' } }),
    );
    expect(crane.kind).toBe('transform');
    // A property that is not plain text never reaches the Locked Set test: the request is refused as unreadable.
    const listed = await rejection(
      g.tools.submit({
        ...req({ role: 'lighting', requestKind: 'extension-command', action: 'maxgaffer.match-camera', objectIds: [PODIUM] }),
        values: { property: ['Position'], value: '1, 2, 3' },
      } as unknown as ActionRequest),
    );
    expect(listed.code).toBe('invalid-input');
    expect((await g.lockedSet.check('veranza')).result).toBe('unchanged');
  });

  it('RV6 a write to a locked object is refused at approval when the object was locked after it was asked for', async () => {
    const g = fresh();
    const change = await newChange(g, setProperty('Scale', '120, 120, 120', [CRANE]));
    await g.lockedSet.lock('veranza', [CRANE]);
    expect((await rejection(g.decisions.approve(change.id))).code).toBe('locked-set');
    expect((await g.changes.get(change.id)).state).toBe('awaiting-approval');
    expect((await g.lockedSet.check('veranza')).result).toBe('unchanged');
  });
});

describe('B2 · Recovery Points are ordered against Changes by the order of writes', () => {
  it('RV7 restoring the point a Free Script took undoes it when the clock moves on every read', async () => {
    const g = ticking();
    const change = await newChange(g, collapse());
    const applied = await g.decisions.approve(change.id);
    expect(applied.afterCheck?.action).toBe('recovery-point-offered');
    const pointId = applied.recoveryPointId!;
    expect((await g.recovery.preview(pointId)).changes.map((c) => c.id)).toContain(change.id);
    const out = await g.recovery.restore(pointId, { confirm: true });
    expect(out.reversedChangeIds).toContain(change.id);
    expect((await g.changes.get(change.id)).state).toBe('reversed');
    expect((await g.lockedSet.check('veranza')).result).toBe('unchanged');
  });

  it('RV8 a point taken while a Change is applying lists that Change when its write lands after the point', async () => {
    const g = ticking(15);
    const material = g.decisions.approve('chg-0147');
    await whenApplying(g, 'chg-0147');
    // A Free Script approved meanwhile takes its Recovery Point before chg-0147 writes.
    const script = await newChange(g, req({ role: 'technical', requestKind: 'free-script', action: 'free-script.propose', values: { script: '-- nothing', purpose: 'Test' } }));
    const scriptApplied = g.decisions.approve(script.id);
    await whenApplying(g, script.id);
    const pointId = (await g.changes.get(script.id)).recoveryPointId!;
    await material;
    await scriptApplied;
    expect((await g.recovery.preview(pointId)).changes.map((c) => c.id)).toContain('chg-0147');
  });
});

describe('B3 · Recovery Points and Changes follow the scene, and act only on the Attached Scene', () => {
  it('RV9 after Save As, restoring an older point undoes the Changes applied before and after the Save As', async () => {
    const g = fresh();
    await g.decisions.approve('chg-0147');
    await g.scene.saveAsVersion('veranza', 'Test');
    const later = await newChange(g, moveCrane());
    await g.decisions.approve(later.id);
    const out = await g.recovery.restore(TODAY_POINT, { confirm: true });
    expect(out.reversedChangeIds).toEqual([later.id, 'chg-0147']);
    expect((await g.changes.get('chg-0147')).state).toBe('reversed');
    expect((await g.changes.get(later.id)).state).toBe('reversed');
  });

  it('RV10 a point taken after Save As lists a Change asked for before it and approved after it', async () => {
    const g = fresh();
    await g.scene.saveAsVersion('veranza', 'Test');
    const point = await g.recovery.take('veranza');
    const applied = await g.decisions.approve('chg-0147');
    expect(applied.sceneFileName).toBe(point.sceneFileName);
    expect((await g.recovery.preview(point.id)).changes.map((c) => c.id)).toContain('chg-0147');
  });

  it('RV11 with another scene attached, approve, restore and reverse are refused and name both scenes', async () => {
    const g = fresh();
    await g.decisions.approve('chg-0147');
    const change = await newChange(g, assignWall());
    await g.max.detach('veranza');
    await g.max.attach('veranza', 'Untitled_test_scene.max', { linkScene: true });

    const approve = await rejection(g.decisions.approve(change.id));
    expect(approve.code).toBe('invalid-state');
    expect(approve.message).toContain('Veranza_Tower_A_v14.max');
    expect(approve.message).toContain('Untitled_test_scene.max');
    expect((await g.changes.get(change.id)).state).toBe('awaiting-approval');

    const restore = await rejection(g.recovery.restore(TODAY_POINT, { confirm: true }));
    expect(restore.code).toBe('invalid-state');
    expect(restore.message).toContain('Untitled_test_scene.max');

    const reverse = await rejection(g.decisions.reverse('chg-0147'));
    expect(reverse.code).toBe('invalid-state');
    expect(reverse.message).toContain('Untitled_test_scene.max');
    expect((await g.changes.get('chg-0147')).state).toBe('awaiting-verdict');
  });
});

describe('B4 · generated ids never collide with seeded ids', () => {
  /** Every string shaped like a Guard id in a fresh Guard's reads. */
  async function seededIds(g: Guard): Promise<Set<string>> {
    const projects = await g.projects.list();
    const reads: unknown[] = [projects, await g.workflows.list(), await g.hub.connectors(), await g.hub.extensions(), await g.settings.get()];
    reads.push(await g.library.search({}), await g.library.holding(), await g.render.pool(), await g.settings.standards());
    for (const p of projects) {
      reads.push(
        await g.changes.list(p.id),
        await g.recovery.list(p.id),
        await g.rules.list(p.id),
        await g.tasks.list(p.id),
        await g.explorer.list(p.id),
        await g.history.list(p.id),
        await g.session.get(p.id),
        await g.conversation.get(p.id),
        await g.pictures.list(p.id),
        await g.shots.list(p.id),
        await g.render.jobs(p.id),
      );
    }
    const ids = new Set<string>();
    JSON.stringify(reads, (_key, value: unknown) => {
      if (typeof value === 'string' && /^[a-z][a-z0-9]*-\d{4,}$/.test(value)) ids.add(value);
      return value;
    });
    return ids;
  }

  it('RV12 the first Workflow run, a Recovery Point after twenty Standing Rules, and other new ids are not seeded ids', async () => {
    const seeded = await seededIds(fresh());
    expect(seeded.has('wfrun-0001')).toBe(true);
    expect(seeded.has('rp-0021')).toBe(true);

    const g = fresh();
    const made: string[] = [];
    made.push((await g.workflows.run('wf-reference-to-material', 'veranza')).id);
    for (let i = 0; i < 20; i += 1) made.push((await g.rules.add('veranza', `Rule ${i}`)).id);
    const point = await g.recovery.take('veranza');
    made.push(point.id);
    made.push((await g.session.end('veranza')).id);
    made.push((await g.scene.saveAsVersion('veranza', 'Test')).id);
    const tasks = await g.tasks.list('veranza');
    made.push(...tasks.map((t) => t.id).filter((id) => !seeded.has(id)));
    expect(made.filter((id) => seeded.has(id))).toEqual([]);

    // The point is Veranza's own: preview and restore act on Veranza, not on Alder.
    expect((await g.recovery.preview(point.id)).point.projectId).toBe('veranza');
  });
});

describe('S1 · a Standing Approval is not honoured in an interrupted session', () => {
  it('RV13 after 3ds Max closes and opens again, a matching request waits, and approve is refused until the session is resumed', async () => {
    const g = fresh();
    const first = await newChange(g, assignWall());
    await g.decisions.approve(first.id, { standingApproval: true });
    await g.decisions.keep(first.id);

    await g.demo.setMaxRunning(false);
    await g.demo.setMaxRunning(true);
    expect((await g.session.get('veranza')).state).toBe('interrupted');

    const out = await g.tools.submit(assignWall('Travertine_Veranza_01'));
    expect(out.status).toBe('awaiting-decision');
    if (out.status !== 'awaiting-decision') return;
    expect((await rejection(g.decisions.approve(out.changeId))).code).toBe('invalid-state');
    expect((await g.changes.get(out.changeId)).state).toBe('awaiting-approval');

    await g.session.resume('veranza');
    expect((await g.decisions.approve(out.changeId)).state).toBe('awaiting-verdict');
  });
});

describe('S2 · every check is made again just before the write', () => {
  it('RV14 locking the object while its move is applying stops the move', async () => {
    const g = fresh(15);
    const change = await newChange(g, moveCrane());
    const approving = rejection(g.decisions.approve(change.id));
    await whenApplying(g, change.id);
    await g.lockedSet.lock('veranza', [CRANE]);
    expect((await approving).code).toBe('locked-set');
    expect((await g.changes.get(change.id)).state).toBe('awaiting-approval');
    expect((await g.lockedSet.check('veranza')).result).toBe('unchanged');
  });

  it('RV15 3ds Max stopping responding during the apply stops it', async () => {
    const g = fresh(15);
    const approving = rejection(g.decisions.approve('chg-0147'));
    await whenApplying(g, 'chg-0147');
    await g.demo.setMaxConnection('veranza', 'not-responding');
    expect((await approving).code).toBe('max-unavailable');
    expect((await g.changes.get('chg-0147')).state).toBe('awaiting-approval');
  });

  it('RV16 the session ending during the apply stops it', async () => {
    const g = fresh(15);
    const approving = rejection(g.decisions.approve('chg-0147'));
    await whenApplying(g, 'chg-0147');
    await g.session.end('veranza');
    expect((await approving).code).toBe('invalid-state');
    expect((await g.changes.get('chg-0147')).state).toBe('awaiting-approval');
  });

  it('RV17 switching the Extension off during the apply stops it', async () => {
    const g = fresh(15);
    const change = await newChange(g, req({ role: 'material', requestKind: 'extension-command', action: 'matforge.assign', objectIds: WALL, values: { material: 'Travertine_Honed_MatForge' } }));
    const approving = rejection(g.decisions.approve(change.id));
    await whenApplying(g, change.id);
    await g.hub.setExtensionEnabled('matforge', false);
    expect((await approving).code).toBe('extension-off');
    expect((await g.changes.get(change.id)).state).toBe('awaiting-approval');
  });

  it('RV18 restore, take and detach are refused while a Change of the Project is applying', async () => {
    const g = fresh(15);
    const approving = g.decisions.approve('chg-0147', { standingApproval: true });
    await whenApplying(g, 'chg-0147');
    expect((await rejection(g.recovery.restore(TODAY_POINT, { confirm: true }))).code).toBe('invalid-state');
    expect((await rejection(g.recovery.take('veranza'))).code).toBe('invalid-state');
    expect((await rejection(g.max.detach('veranza'))).code).toBe('invalid-state');
    expect((await approving).state).toBe('awaiting-verdict');
    expect((await g.session.get('veranza')).standingApprovals).toHaveLength(1);
    expect((await g.max.status('veranza')).attachedScene?.fileName).toBe('Veranza_Tower_A_v14.max');
  });
});

describe('S3 · reverse respects the Locked Set as it is now', () => {
  it('RV19 reversing a move of an object locked since is refused', async () => {
    const g = fresh();
    const change = await newChange(g, moveCrane());
    await g.decisions.approve(change.id);
    await g.lockedSet.lock('veranza', [CRANE]);
    const error = await rejection(g.decisions.reverse(change.id));
    expect(error.code).toBe('locked-set');
    expect(error.details?.objectNames).toEqual(['Site_Crane_Temp']);
    expect((await g.changes.get(change.id)).state).toBe('awaiting-verdict');
    expect((await g.lockedSet.check('veranza')).result).toBe('unchanged');
  });
});

describe('S4 · an archived Project takes no scene writes', () => {
  it('RV20 reverse, Recovery Points, Save As and every Locked Set edit are refused as archived', async () => {
    const g = fresh();
    await settleVeranza(g);
    await g.projects.archive('veranza');
    const calls: [string, () => Promise<unknown>][] = [
      ['reverse', () => g.decisions.reverse('chg-0144')],
      ['take', () => g.recovery.take('veranza')],
      ['restore', () => g.recovery.restore(TODAY_POINT, { confirm: true })],
      ['saveAsVersion', () => g.scene.saveAsVersion('veranza', 'Test')],
      ['unlock', () => g.lockedSet.unlock('veranza', [PODIUM])],
      ['lock', () => g.lockedSet.lock('veranza', [CRANE])],
      ['lockLayer', () => g.lockedSet.lockLayer('veranza', 'SITE_Temporary')],
      ['lockSelection', () => g.lockedSet.lockSelection('veranza')],
      ['refingerprint', () => g.lockedSet.refingerprint('veranza', [PODIUM], { confirm: true })],
    ];
    for (const [name, call] of calls) {
      expect((await rejection(call())).code, name).toBe('project-archived');
    }
    expect((await g.changes.get('chg-0144')).state).toBe('kept');
    expect((await g.lockedSet.get('veranza')).count).toBe((await fresh().lockedSet.get('veranza')).count);
  });

  it('RV21 archiving drops the Standing Approvals, so none survives bringing the Project back', async () => {
    const g = fresh();
    await g.decisions.approve('chg-0147', { standingApproval: true });
    await g.decisions.keep('chg-0147');
    expect((await g.session.get('veranza')).standingApprovals).toHaveLength(1);
    await g.projects.archive('veranza');
    expect((await g.session.get('veranza')).standingApprovals).toHaveLength(0);
    await g.projects.restoreFromArchive('veranza');
    const out = await g.tools.submit(req({ role: 'material', action: 'material.assign', objectIds: WALL, groupName: 'West facade cladding', values: { material: 'Travertine_Veranza_02_Warm' } }));
    expect(out.status).toBe('awaiting-decision');
  });
});

describe('S5 · accepting a Quote checks the Extension again', () => {
  it('RV22 a Quote of an Extension switched off since cannot be accepted, and nothing is spent', async () => {
    const g = fresh();
    const out = await g.tools.submit(req({ role: 'material', requestKind: 'extension-command', action: 'matforge.build-from-photo' }));
    if (out.status !== 'quoted') throw new Error(`expected quoted, got ${out.status}`);
    const spend = (await g.projects.get('veranza')).spendCents;
    await g.hub.setExtensionEnabled('matforge', false);
    expect((await rejection(g.decisions.acceptQuote(out.quoteId))).code).toBe('extension-off');
    expect((await g.projects.get('veranza')).spendCents).toBe(spend);
    expect((await g.conversation.get('veranza')).quotes[out.quoteId].state).toBe('awaiting');
  });
});

describe('S6 · the price, label and Connector of a paid step come from the Guard', () => {
  it('RV23 an Extension Command is quoted at its own price, label and Connector, whatever the request says', async () => {
    const g = fresh();
    const out = await g.tools.submit(
      req({
        role: 'material',
        requestKind: 'extension-command',
        action: 'matforge.build-from-photo',
        paid: { connectorId: 'runway', amountCents: 1, label: 'Free trial' },
      }),
    );
    if (out.status !== 'quoted') throw new Error(`expected quoted, got ${JSON.stringify(out)}`);
    const quote = (await g.conversation.get('veranza')).quotes[out.quoteId];
    expect(quote.amountCents).toBe(35);
    expect(quote.connectorId).toBe('higgsfield');
    expect(quote.label).not.toContain('Free trial');
    expect(quote.label).toContain('MatForge');
  });

  it('RV24 a picture through a Connector that makes no pictures is refused', async () => {
    const g = fresh();
    for (const projectId of ['veranza', 'birchfield']) {
      const out = await g.tools.submit(picture(projectId, 'desk'));
      expect(out.status, projectId).toBe('refused');
    }
    expect(Object.keys((await g.conversation.get('birchfield')).quotes)).toHaveLength(0);
  });

  it('RV25 a picture on an NDA Project is refused whatever the request says it sends, and a Quote made before the Project turned NDA is not spent', async () => {
    const g = fresh();
    const out = await g.tools.submit(picture('veranza', 'higgsfield'));
    if (out.status !== 'quoted') throw new Error(`expected quoted, got ${out.status}`);
    const spend = (await g.projects.get('veranza')).spendCents;
    await g.projects.update('veranza', { setting: 'nda', confirmSettingChange: true });
    await rejection(g.decisions.acceptQuote(out.quoteId));
    expect((await g.projects.get('veranza')).spendCents).toBe(spend);
    for (const connectorId of ['higgsfield', 'runway']) {
      expect(refusalCode(await g.tools.submit(picture('birchfield', connectorId))), connectorId).toBe('nda');
    }
  });
});

describe('S7 · the Recovery Point a Free Script waits on is kept', () => {
  it('RV26 five later points do not prune it, and restoring it undoes the Free Script', async () => {
    const g = fresh();
    const change = await newChange(g, collapse());
    const applied = await g.decisions.approve(change.id);
    expect(applied.afterCheck?.action).toBe('recovery-point-offered');
    for (let i = 0; i < 5; i += 1) await g.recovery.take('veranza');
    const points = await g.recovery.list('veranza');
    expect(points.map((p) => p.id)).toContain(applied.recoveryPointId);
    expect(points.filter((p) => p.id !== applied.recoveryPointId)).toHaveLength(5);
    expect((await g.recovery.restore(applied.recoveryPointId!, { confirm: true })).reversedChangeIds).toContain(change.id);
  });

  it('RV27 Keep is decided on a fresh Locked Set check: after the present state is taken as locked, Keep passes', async () => {
    const g = fresh();
    const change = await newChange(g, collapse());
    await g.decisions.approve(change.id);
    expect((await rejection(g.decisions.keep(change.id))).code).toBe('locked-set');
    await g.lockedSet.refingerprint('veranza', [MULLIONS], { confirm: true });
    expect((await g.lockedSet.check('veranza')).result).toBe('unchanged');
    expect((await g.decisions.keep(change.id)).state).toBe('kept');
  });
});

describe('S8 · restore removes what its preview says is discarded', () => {
  it('RV28 an object placed and a locked object disturbed after the point are gone after the restore', async () => {
    const g = fresh();
    const count = (await g.projects.get('veranza')).objectCount;
    expect((await g.library.useInScene('lib-a01', 'veranza')).status).toBe('done');
    await g.demo.disturbLockedObject('veranza');
    expect((await g.projects.get('veranza')).objectCount).toBe(count! + 1);
    await g.recovery.restore(TODAY_POINT, { confirm: true });
    expect((await g.projects.get('veranza')).objectCount).toBe(count);
    expect((await g.scene.objects('veranza', { text: 'Olive' })).rows).toHaveLength(0);
    expect((await g.lockedSet.check('veranza')).result).toBe('unchanged');
  });
});

describe('S9 · the AI side does not name who asked or what the approval card says', () => {
  it('RV29 requestedBy and values.title from the AI side are dropped, and the request is not kept by reference', async () => {
    const g = fresh();
    const seat = (await g.settings.get()).seats.find((s) => s.current)!.person.name;
    const request = req({
      role: 'technical',
      action: 'object.set-aside',
      objectIds: [CRANE],
      values: { title: 'Tidy the site, nothing else' },
      requestedBy: { seatId: 'seat-dev', name: 'Dev' } as ActionRequest['requestedBy'],
    });
    const change = await newChange(g, request);
    expect(change.title).toBe('Set Site_Crane_Temp aside');
    expect(change.requestedBy.name).toBe(seat);
    expect((await g.history.list('veranza'))[0].person).toBe(seat);
    request.objectIds!.push(PODIUM);
    request.values!.title = 'Changed later';
    const again = await g.changes.get(change.id);
    expect(again.group.objectIds).toEqual([CRANE]);
    expect(again.title).toBe('Set Site_Crane_Temp aside');
  });
});

describe('S10 · a Connector signs in only with its key stored', () => {
  it('RV30 Runway with no key, and Higgsfield after its key is removed, cannot sign in', async () => {
    const g = fresh();
    expect((await rejection(g.hub.signIn('runway'))).code).toBe('sign-in-unavailable');
    expect(refusalCode(await g.tools.submit(picture('veranza', 'runway')))).toBe('connector-unavailable');
    await g.settings.removeKey('key-higgsfield');
    const error = await rejection(g.hub.signIn('higgsfield'));
    expect(error.code).toBe('sign-in-unavailable');
    expect(error.message).toContain('Settings');
    await g.settings.storeKey('key-higgsfield', 'typed');
    const higgsfield = (await g.hub.connectors()).find((c) => c.id === 'higgsfield')!;
    expect(higgsfield.stateText).not.toContain('removed');
    expect((await g.hub.signIn('higgsfield')).state).toBe('signed-in');
  });
});

describe('O1 · only the ten Roles may ask', () => {
  it('RV31 a request with no Role, an unknown Role or an inherited name is refused before anything else', async () => {
    const g = fresh();
    for (const role of ['bogus', '__proto__', 'constructor', 'toString', '']) {
      const out = await g.tools.submit({ ...assignWall(), role } as unknown as ActionRequest);
      expect(refusalCode(out), String(role)).toBe('unknown-action');
    }
    // No Role at all is not a request the Guard can read (the shape check of R1).
    expect((await rejection(g.tools.submit({ ...assignWall(), role: undefined } as unknown as ActionRequest))).code).toBe('invalid-input');
    const changes = await g.changes.list('veranza');
    expect(changes.filter((c) => c.state === 'awaiting-approval').map((c) => c.id)).toEqual(['chg-0147']);
  });
});

describe('Minor', () => {
  it('RV32 M1 a link with a broken escape is read, and only a Guard error can leave the Guard', async () => {
    const g = fresh();
    const held = await g.library.fetchLink('polyhaven.com/a/oak_100%');
    // The broken escape is kept as typed and read as the asset's name.
    expect(held.sourceId).toBe('polyhaven');
    expect(held.fileName).toBe('oak_100_.zip');
  });

  // Local only: the event arrives over a separate stream, so the test cannot read it synchronously after the call.
  itLocal('RV33 M2 a Change applied under a Standing Approval tells the scene', async () => {
    const g = fresh();
    const first = await newChange(g, assignWall());
    await g.decisions.approve(first.id, { standingApproval: true });
    const topics: string[] = [];
    g.subscribe((e) => topics.push(e.topic));
    const out = await g.tools.submit(assignWall('Travertine_Veranza_01'));
    expect(out.status).toBe('applied-under-standing-approval');
    expect(topics).toContain('scene');
  });

  it('RV34 M3 after the session-start point is pruned, the session no longer names it', async () => {
    const g = fresh();
    for (let i = 0; i < 5; i += 1) await g.recovery.take('veranza');
    const session = await g.session.get('veranza');
    const ids = (await g.recovery.list('veranza')).map((p) => p.id);
    if (session.recoveryPointId !== null) expect(ids).toContain(session.recoveryPointId);
    if (session.recoveryPointId === null) expect(session.recoveryPoint).toBeNull();
  });
});

// ---------- Second review (R1 to R5 and the minor items) ----------

const changeCount = async (g: Guard, projectId = 'veranza') => (await g.changes.list(projectId)).length;
const messageCount = async (g: Guard, projectId = 'veranza') => (await g.conversation.get(projectId)).messages.length;
const quoteCount = async (g: Guard, projectId = 'veranza') => Object.keys((await g.conversation.get(projectId)).quotes).length;

/** Submits a request that is not plain text where it must be, and expects it refused with nothing made. */
async function expectUnreadable(g: Guard, request: unknown, label: string): Promise<void> {
  const changes = await changeCount(g);
  const messages = await messageCount(g);
  const quotes = await quoteCount(g);
  const error = await rejection(g.tools.submit(request as ActionRequest));
  expect(error.code, label).toBe('invalid-input');
  expect(error.message, label).not.toMatch(/undefined|object Object|TypeError/);
  expect(await changeCount(g), label).toBe(changes);
  expect(await messageCount(g), label).toBe(messages);
  expect(await quoteCount(g), label).toBe(quotes);
}

describe('R1 · a request whose fields are not plain text is refused before anything is made', () => {
  it('RV35 a listed property through an Extension Command does not write the locked wall', async () => {
    const g = fresh();
    await expectUnreadable(
      g,
      { ...req({ role: 'lighting', requestKind: 'extension-command', action: 'maxgaffer.match-camera', objectIds: [PODIUM] }), values: { property: ['Position'], value: '1, 2, 3' } },
      'match-camera Position',
    );
    expect((await g.lockedSet.check('veranza')).result).toBe('unchanged');
  });

  it('RV36 a listed action and a listed property do not write Vertices on a locked object', async () => {
    const g = fresh();
    await expectUnreadable(g, { ...req({ role: 'modelling', action: 'property.set', objectIds: [MULLIONS] }), action: ['property.set'], values: { property: ['Vertices'], value: '12' } }, 'listed action');
    await expectUnreadable(g, { ...req({ role: 'modelling', action: 'property.set', objectIds: [MULLIONS] }), values: { property: ['Vertices'], value: '12' } }, 'listed property');
    expect((await g.lockedSet.check('veranza')).result).toBe('unchanged');
  });

  it('RV37 a listed Layer property does not set the locked wall aside', async () => {
    const g = fresh();
    await expectUnreadable(
      g,
      { ...req({ role: 'lighting', requestKind: 'extension-command', action: 'maxgaffer.match-camera', objectIds: [PODIUM] }), values: { property: ['Layer'], value: 'Sthyra_Set_Aside' } },
      'listed Layer',
    );
    expect(await g.scene.setAside('veranza')).toEqual(await fresh().scene.setAside('veranza'));
  });

  it('RV38 a group name that is a number makes no Change and no card', async () => {
    const g = fresh();
    await expectUnreadable(g, { ...assignWall(), groupName: 7 }, 'numeric groupName');
  });

  // Local only: a BigInt and other values JSON cannot carry never reach the wire.
  itLocal('RV39 every field, given a number, a boolean, null, a list, an object or a BigInt where it must not be, is refused', async () => {
    const g = fresh();
    const bad: Record<string, unknown> = { number: 5, boolean: true, null: null, list: ['x'], object: { a: 'b' }, bigint: BigInt(5) };
    const base = (): Record<string, unknown> => ({
      ...assignWall(),
      declaredLevel: 'change',
      paid: { connectorId: 'higgsfield', amountCents: 60, label: 'Make a picture' },
      sendsPicture: { connectorId: 'higgsfield' },
    });
    const fields: { path: string[]; skip?: string[] }[] = [
      { path: ['projectId'] },
      { path: ['role'] },
      { path: ['requestKind'] },
      { path: ['action'] },
      { path: ['declaredLevel'] },
      { path: ['groupName'] },
      { path: ['objectIds'], skip: ['list'] },
      { path: ['objectIds', '0'] },
      { path: ['values'], skip: ['object'] },
      { path: ['values', 'material'] },
      { path: ['paid'] },
      { path: ['paid', 'connectorId'] },
      { path: ['paid', 'amountCents'], skip: ['number'] },
      { path: ['paid', 'label'] },
      { path: ['sendsPicture'] },
      { path: ['sendsPicture', 'connectorId'] },
    ];
    for (const field of fields) {
      for (const [name, value] of Object.entries(bad)) {
        if (field.skip?.includes(name)) continue;
        const request = base();
        let at = request as Record<string, unknown>;
        for (const key of field.path.slice(0, -1)) at = at[key] as Record<string, unknown>;
        at[field.path[field.path.length - 1]] = value;
        await expectUnreadable(g, request, `${field.path.join('.')} as ${name}`);
      }
    }
    // A request that is not an object at all.
    for (const request of [null, 'property.set', 5, ['x']]) await expectUnreadable(g, request, `request ${String(request)}`);
  });
});

describe('R2 · a value that is not text never leaves a Change applying', () => {
  it('RV40 a material that is a number is refused before a Change exists, so nothing can be left applying', async () => {
    const g = fresh();
    await expectUnreadable(g, { ...assignWall(), values: { material: 5 } }, 'material 5');
    expect((await g.changes.list('veranza')).filter((c) => c.state === 'applying')).toEqual([]);
    // The Project can still be worked: a Recovery Point can be taken and chg-0147 decided.
    await g.recovery.take('veranza');
    expect((await g.decisions.approve('chg-0147')).state).toBe('awaiting-verdict');
  });

  it('RV41 under a Standing Approval the same request writes nothing, makes no Change Record and no History beyond the refusal', async () => {
    const g = fresh();
    await g.decisions.approve('chg-0147', { standingApproval: true });
    const history = (await g.history.list('veranza')).length;
    const walls = (await g.scene.objects('veranza', { text: 'Facade_Cladding_West' })).rows.map((r) => r.material);
    await expectUnreadable(g, { ...req({ role: 'material', action: 'material.assign', objectIds: WALL, groupName: 'West facade cladding' }), values: { material: 5 } }, 'standing 5');
    expect((await g.scene.objects('veranza', { text: 'Facade_Cladding_West' })).rows.map((r) => r.material)).toEqual(walls);
    const added = (await g.history.list('veranza')).slice(0, (await g.history.list('veranza')).length - history);
    expect(added.map((h) => h.kind)).not.toContain('change-record');
    expect(added.map((h) => h.kind)).not.toContain('approval');
  });
});

describe('R3 · a Change whose object a restore removed is not applied', () => {
  it('RV42 approve refuses, naming the object, and the Change still waits', async () => {
    const g = fresh();
    expect((await g.library.useInScene('lib-a01', 'veranza')).status).toBe('done');
    const added = (await g.scene.objects('veranza', { text: 'Olive' })).rows[0];
    const change = await newChange(g, req({ role: 'material', action: 'material.assign', objectIds: [added.objectId], values: { material: 'Bark_Dark' } }));
    await g.recovery.restore(TODAY_POINT, { confirm: true });
    const error = await rejection(g.decisions.approve(change.id));
    expect(error.code).toBe('invalid-state');
    expect(error.message).toContain(added.name);
    expect((await g.changes.get(change.id)).state).toBe('awaiting-approval');
    expect(await g.changes.record(change.id)).toBeNull();
    expect((await g.decisions.reject(change.id)).state).toBe('rejected');
  });
});

describe('R4 · a Change put back after the wait leaves no trace in the Recovery Points, and History says so', () => {
  it('RV43 a Free Script put back three times keeps the Recovery Point list as it was', async () => {
    const g = fresh(15);
    await g.recovery.take('veranza');
    await g.recovery.take('veranza');
    const script = await newChange(g, collapse());
    const before = (await g.recovery.list('veranza')).map((p) => p.id);
    for (let i = 0; i < 3; i += 1) {
      const approving = rejection(g.decisions.approve(script.id));
      await whenApplying(g, script.id);
      await g.demo.setMaxConnection('veranza', 'busy');
      expect((await approving).code).toBe('max-unavailable');
      await g.demo.setMaxConnection('veranza', 'connected');
      expect((await g.changes.get(script.id)).state).toBe('awaiting-approval');
    }
    expect((await g.recovery.list('veranza')).map((p) => p.id)).toEqual(before);
    const putBack = (await g.history.list('veranza')).filter((h) => h.summary.startsWith(`${script.id} was not applied: `));
    expect(putBack).toHaveLength(3);
    expect(putBack[0].summary).toMatch(/ It waits for a decision again\.$/);
  });

  it('RV44 an ordinary Change put back by the session ending says so in History', async () => {
    const g = fresh(15);
    const approving = rejection(g.decisions.approve('chg-0147'));
    await whenApplying(g, 'chg-0147');
    await g.session.end('veranza');
    await approving;
    const newest = (await g.history.list('veranza')).find((h) => h.changeId === 'chg-0147' || h.summary.startsWith('chg-0147'));
    expect(newest?.summary).toMatch(/^chg-0147 was not applied: .+\. It waits for a decision again\.$/);
  });
});

describe('R5 · restoring the before-restore point brings back what the restore took out', () => {
  it('RV45 the Changes come back in their states, the added object comes back, and the Locked Set is unchanged', async () => {
    const g = fresh();
    await g.decisions.approve('chg-0147');
    await g.decisions.keep('chg-0147');
    const travertine = (await g.scene.objects('veranza', { text: 'Facade_Cladding_West' })).rows.map((r) => r.material);
    expect((await g.library.useInScene('lib-a01', 'veranza')).status).toBe('done');
    const count = (await g.projects.get('veranza')).objectCount;
    const out = await g.recovery.restore(TODAY_POINT, { confirm: true });
    expect((await g.changes.get('chg-0147')).state).toBe('reversed');

    const preview = await g.recovery.preview(out.beforeRestore.id);
    expect(preview.ownWorkNote).toContain('chg-0147');
    await g.recovery.restore(out.beforeRestore.id, { confirm: true });
    expect((await g.changes.get('chg-0147')).state).toBe('kept');
    expect((await g.scene.objects('veranza', { text: 'Facade_Cladding_West' })).rows.map((r) => r.material)).toEqual(travertine);
    expect((await g.scene.objects('veranza', { text: 'Olive' })).rows).toHaveLength(1);
    expect((await g.projects.get('veranza')).objectCount).toBe(count);
    expect((await g.lockedSet.check('veranza')).result).toBe('unchanged');
    expect((await g.session.get('veranza')).standingApprovals).toHaveLength(0);
  });
});

describe('Minor, second review', () => {
  it('RV46 the object count stays in step through detach, attach and restore', async () => {
    const g = fresh();
    const count = (await g.projects.get('veranza')).objectCount!;
    await g.library.useInScene('lib-a01', 'veranza');
    await g.max.detach('veranza');
    await g.max.attach('veranza', 'Veranza_Tower_A_v14.max');
    expect((await g.projects.get('veranza')).objectCount).toBe(count + 1);
    await g.recovery.restore(TODAY_POINT, { confirm: true });
    expect((await g.projects.get('veranza')).objectCount).toBe(count);
  });

  it('RV47 Save As carries the new name onto the Change Records of the Changes it carries', async () => {
    const g = fresh();
    await g.decisions.approve('chg-0147');
    const version = await g.scene.saveAsVersion('veranza', 'Test');
    expect((await g.changes.record('chg-0147'))?.sceneFileName).toBe(version.fileName);
  });

  it('RV48 an archived Project takes no work at all, but can still be read, ended, detached, brought back and duplicated', async () => {
    const g = fresh();
    await settleVeranza(g);
    await g.projects.archive('veranza');
    const refused: [string, () => Promise<unknown>][] = [
      ['runCheck', () => g.scene.runCheck('veranza', 'health')],
      ['ignore', () => g.scene.ignore('chk-0001-f01', 'Not needed')],
      ['setDrawingDifferenceState', () => g.scene.setDrawingDifferenceState('dd-vz-201d-1', 'noted')],
      ['openVantage', () => g.render.openVantage('veranza')],
      ['rules.add', () => g.rules.add('veranza', 'Keep the podium as it is')],
      ['rules.confirm', () => g.rules.confirm('rule-0106')],
      ['rules.dismiss', () => g.rules.dismiss('rule-0107')],
      ['rules.retire', () => g.rules.retire('rule-0101')],
    ];
    for (const [name, call] of refused) expect((await rejection(call())).code, name).toBe('project-archived');
    expect((await g.rules.list('veranza')).map((r) => r.state)).toEqual((await fresh().rules.list('veranza')).map((r) => r.state));
    await g.scene.checks('veranza');
    await g.session.end('veranza');
    await g.max.detach('veranza');
    await g.projects.duplicate('veranza', 'Veranza copy');
    expect((await g.projects.restoreFromArchive('veranza')).archived).toBe(false);
  });
});

describe('R1 neighbours · an area method given a value that is not text refuses it with a Guard error', () => {
  it('RV49 a relink path, a placing and a Standing Rule that are not text are refused, and nothing is written', async () => {
    const g = fresh();
    const dependency = (await g.scene.dependencies('veranza'))[0];
    expect((await rejection(g.scene.relink('veranza', [{ id: dependency.id, newPath: 5 } as never]))).code).toBe('invalid-input');
    const count = (await g.projects.get('veranza')).objectCount;
    expect((await rejection(g.library.useInScene('lib-a01', 'veranza', { placing: 5 } as never))).code).toBe('invalid-input');
    expect((await g.projects.get('veranza')).objectCount).toBe(count);
    expect((await rejection(g.rules.add('veranza', ['Keep the podium'] as never))).code).toBe('invalid-input');
  });
});
