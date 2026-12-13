// The review vectors (plan T7, H): what a request is comes from the Guard's own tables, and every
// check that guards a decision is made again on live state when the person decides.
// Each test name starts with its vector id.

import { createGuardUnderTest as createSampleGuard, itLocal } from '../../../test-support';
import { GuardError, type ActionRequest, type Change, type RequestOutcome } from '../types';

const NOW = new Date('2026-12-09T10:00:00Z');
const fresh = (applyStepMs = 0) => createSampleGuard({ latencyMs: 0, applyStepMs, now: () => NOW });
const WALL = ['obj-vz-2041', 'obj-vz-2042', 'obj-vz-2043'];
const PODIUM = 'obj-vz-0007';

type Guard = ReturnType<typeof fresh>;

function req(partial: Partial<ActionRequest> & Pick<ActionRequest, 'action'>): ActionRequest {
  return { projectId: 'veranza', role: 'coordinator', requestKind: 'typed-action', ...partial };
}

const setProperty = (property: string, value: string, objectIds = WALL) =>
  req({ role: 'material', action: 'property.set', objectIds, groupName: 'West facade cladding', values: { property, value } });

const assignWall = (material = 'Travertine_Veranza_02_Warm') =>
  req({ role: 'material', action: 'material.assign', objectIds: WALL, groupName: 'West facade cladding', values: { material } });

const command = (action: string, objectIds?: string[], extra: Partial<ActionRequest> = {}) =>
  req({ role: 'technical', requestKind: 'extension-command', action, objectIds, ...extra });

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

async function changeOf(g: Guard, out: RequestOutcome): Promise<Change> {
  if (out.status !== 'awaiting-decision' && out.status !== 'applied-under-standing-approval') {
    throw new Error(`expected a Change, got ${out.status}`);
  }
  return g.changes.get(out.changeId);
}

async function details(g: Guard, objectId: string): Promise<Record<string, string>> {
  const out = await g.tools.submit(req({ action: 'object.details', objectIds: [objectId] }));
  if (out.status !== 'done') throw new Error(`expected done, got ${out.status}`);
  return Object.fromEntries(out.rows.map((r) => [r.label, r.value]));
}

/** A Standing Approval for "Bump amount" on the three facade objects, given and kept. */
async function bumpStanding(g: Guard): Promise<void> {
  const change = await changeOf(g, await g.tools.submit(setProperty('Bump amount', '0.4')));
  expect(change.kind).toBe('set-property');
  await g.decisions.approve(change.id, { standingApproval: true });
  await g.decisions.keep(change.id);
  expect((await g.session.get('veranza')).standingApprovals).toHaveLength(1);
}

async function expectRequestThenRefusal(g: Guard, projectId: string, run: () => Promise<RequestOutcome>, code: string) {
  const before = await g.history.list(projectId);
  const changesBefore = (await g.changes.list(projectId)).length;
  const out = await run();
  expect(refusalCode(out)).toBe(code);
  const after = await g.history.list(projectId);
  expect(after.length).toBe(before.length + 2);
  expect(after[1].kind).toBe('request');
  expect(after[0].kind).toBe('refusal');
  expect((await g.changes.list(projectId)).length).toBe(changesBefore);
}

describe('Classification comes from the Guard tables', () => {
  it('R1 a Layer change rides on no "Bump amount" Standing Approval: it is a Set Aside', async () => {
    const g = fresh();
    await bumpStanding(g);
    const layerBefore = (await details(g, 'obj-vz-2041')).Layer;
    const out = await g.tools.submit(setProperty('Layer', 'Sthyra_Set_Aside'));
    expect(out.status).toBe('awaiting-decision');
    const change = await changeOf(g, out);
    expect(change.kind).toBe('set-aside');
    expect(change.standingApproval.eligible).toBe(false);
    expect((await details(g, 'obj-vz-2041')).Layer).toBe(layerBefore);
  });

  it('R2 a Material change rides on no "Bump amount" Standing Approval', async () => {
    const g = fresh();
    await bumpStanding(g);
    const out = await g.tools.submit(setProperty('Material', 'Travertine_Veranza_03'));
    expect(out.status).toBe('awaiting-decision');
    expect((await changeOf(g, out)).kind).toBe('assign-material');
  });

  it('R3 the "Bump amount" Standing Approval covers that property on those objects only', async () => {
    const g = fresh();
    await bumpStanding(g);
    expect((await g.tools.submit(setProperty('Bump amount', '0.6'))).status).toBe('applied-under-standing-approval');
    expect((await g.tools.submit(setProperty('UV tiling', '2.0'))).status).toBe('awaiting-decision');
    expect((await g.tools.submit(setProperty('Bump amount', '0.6', ['obj-vz-3101']))).status).toBe('awaiting-decision');
  });

  it('R4 an Extension Command does not ride on a Typed Action Standing Approval', async () => {
    const g = fresh();
    await bumpStanding(g);
    const out = await g.tools.submit(command('maxoptimizer.make-proxies', WALL));
    expect(out.status).toBe('awaiting-decision');
    expect((await changeOf(g, out)).kind).toBe('reshape');
  });

  it('R5 an Extension Command the Hub does not know is refused, whatever its name', async () => {
    const g = fresh();
    for (const action of ['nonexistent.command', 'whatever.assign']) {
      await expectRequestThenRefusal(g, 'veranza', () => g.tools.submit(command(action, WALL)), 'unknown-command');
    }
  });

  it('R6 a Typed Action Standing Approval does not cover matforge.assign, and still covers material.assign', async () => {
    const g = fresh();
    await g.decisions.approve('chg-0147', { standingApproval: true });
    const viaExtension = await g.tools.submit(
      command('matforge.assign', WALL, { role: 'material', groupName: 'West facade cladding', values: { material: 'Travertine_Veranza_02_Warm' } }),
    );
    expect(viaExtension.status).toBe('awaiting-decision');
    expect((await changeOf(g, viaExtension)).kind).toBe('assign-material');
    expect((await g.tools.submit(assignWall())).status).toBe('applied-under-standing-approval');
  });
});

describe('The Locked Set', () => {
  it('R7 property.set on the shape, position or layer of a locked object is refused; a material is not', async () => {
    const g = fresh();
    const changesBefore = (await g.changes.list('veranza')).length;
    for (const property of ['Position', 'Rotation', 'Scale', 'Shape', 'Layer']) {
      const out = await g.tools.submit(setProperty(property, '1', [PODIUM]));
      expect(refusalCode(out), property).toBe('locked-set');
    }
    expect((await g.changes.list('veranza')).length).toBe(changesBefore);
    const material = await g.tools.submit(setProperty('Material', 'Brick_Clinker_Grey', [PODIUM]));
    expect(material.status).toBe('awaiting-decision');
  });

  it('R8 an Extension Command that reshapes a locked object is refused', async () => {
    const g = fresh();
    expect(refusalCode(await g.tools.submit(command('maxoptimizer.make-proxies', [PODIUM])))).toBe('locked-set');
  });

  it('R9 approve checks the live Locked Set again', async () => {
    const g = fresh();
    await g.lockedSet.unlock('veranza', [PODIUM]);
    const out = await g.tools.submit(
      req({ role: 'modelling', action: 'object.transform', objectIds: [PODIUM], values: { position: '41500, 8650, 0' } }),
    );
    const change = await changeOf(g, out);
    await g.lockedSet.lock('veranza', [PODIUM]);
    const error = await rejection(g.decisions.approve(change.id));
    expect(error.code).toBe('locked-set');
    expect((await g.changes.get(change.id)).state).toBe('awaiting-approval');
    const history = await g.history.list('veranza');
    expect(history[0]).toMatchObject({ kind: 'refusal', changeId: change.id });
    expect(await g.changes.record(change.id)).toBeNull();
    expect((await details(g, PODIUM)).Position).toBe('41200, 8650, 0');
  });

  it('R10 locking a facade object makes chg-0147 ineligible on read and in approve', async () => {
    const g = fresh();
    expect((await g.changes.get('chg-0147')).standingApproval.eligible).toBe(true);
    await g.lockedSet.lock('veranza', ['obj-vz-2041']);
    const change = await g.changes.get('chg-0147');
    expect(change.standingApproval.eligible).toBe(false);
    expect(change.standingApproval.reason).toContain('Locked Set');
    expect(change.items.find((i) => i.objectId === 'obj-vz-2041')?.locked).toBe(true);
    const error = await rejection(g.decisions.approve('chg-0147', { standingApproval: true }));
    expect(error.code).toBe('standing-approval-unavailable');
    expect((await g.changes.get('chg-0147')).state).toBe('awaiting-approval');
    expect(await g.changes.record('chg-0147')).toBeNull();
    expect((await g.session.get('veranza')).standingApprovals).toHaveLength(0);
    expect((await g.decisions.approve('chg-0147')).state).toBe('awaiting-verdict');
  });
});

describe('Paid steps and NDA Projects', () => {
  it('R11 a picture through Higgsfield on an NDA Project is refused even when it says it sends no picture', async () => {
    const g = fresh();
    const spend = (await g.projects.get('birchfield')).spendCents;
    const out = await g.tools.submit(
      req({
        projectId: 'birchfield',
        role: 'visualisation',
        action: 'picture.generate',
        paid: { connectorId: 'higgsfield', amountCents: 60, label: 'Finish' },
      }),
    );
    expect(refusalCode(out)).toBe('nda');
    expect(Object.keys((await g.conversation.get('birchfield')).quotes)).toHaveLength(0);
    expect((await g.projects.get('birchfield')).spendCents).toBe(spend);
  });

  it('R12 a paid Extension Command is quoted without a paid flag, and refused on an NDA Project', async () => {
    const g = fresh();
    const build = (projectId: string) => req({ projectId, role: 'material', requestKind: 'extension-command', action: 'matforge.build-from-photo' });
    const veranza = await g.tools.submit(build('veranza'));
    expect(veranza.status).toBe('quoted');
    expect(refusalCode(await g.tools.submit(build('birchfield')))).toBe('nda');
    expect(Object.keys((await g.conversation.get('birchfield')).quotes)).toHaveLength(0);
  });

  // Local only: NaN and Infinity become null in JSON, so the wire cannot carry them.
  itLocal('R13 an amount that is not a positive whole number of cents is refused', async () => {
    const g = fresh();
    const quotesBefore = Object.keys((await g.conversation.get('veranza')).quotes).length;
    const amounts: (number | undefined)[] = [-5000, 0, 0.5, NaN, Infinity, undefined];
    for (const amountCents of amounts) {
      const paid = { connectorId: 'higgsfield', label: 'Build a material' } as { connectorId: string; label: string; amountCents: number };
      if (amountCents !== undefined) paid.amountCents = amountCents;
      // A picture's amount comes from the request; an Extension Command is always quoted at its own price (S6).
      const out = await g.tools.submit(req({ role: 'visualisation', action: 'picture.generate', paid }));
      expect(refusalCode(out), String(amountCents)).toBe('invalid-amount');
    }
    const unpriced = await g.tools.submit(req({ role: 'visualisation', action: 'picture.generate' }));
    expect(refusalCode(unpriced)).toBe('invalid-amount');
    expect(Object.keys((await g.conversation.get('veranza')).quotes).length).toBe(quotesBefore);
    const spend = (await g.projects.get('veranza')).spendCents;
    expect(Number.isSafeInteger(spend)).toBe(true);
    expect(spend).toBe(3840);
  });
});

describe('A Connector that is not signed in', () => {
  const finish = () =>
    req({ projectId: 'alder', role: 'visualisation', action: 'picture.generate', paid: { connectorId: 'higgsfield', amountCents: 60, label: 'Finish' } });

  it('R20 a paid step through a signed-out Connector is refused, and a Quote cannot be accepted after sign-out', async () => {
    const g = fresh();
    const spend = (await g.projects.get('alder')).spendCents;

    // Quoted while signed in, then the person signs out before deciding.
    const quoted = await g.tools.submit(finish());
    if (quoted.status !== 'quoted') throw new Error(`expected quoted, got ${quoted.status}`);
    await g.hub.signOut('higgsfield');
    const error = await rejection(g.decisions.acceptQuote(quoted.quoteId));
    expect(error.code).toBe('connector-unavailable');
    expect((await g.conversation.get('alder')).quotes[quoted.quoteId].state).toBe('awaiting');
    expect((await g.projects.get('alder')).spendCents).toBe(spend);

    // A new request while signed out is refused and makes no Quote.
    const quotesBefore = Object.keys((await g.conversation.get('alder')).quotes).length;
    const historyBefore = (await g.history.list('alder')).length;
    const out = await g.tools.submit(finish());
    expect(refusalCode(out)).toBe('connector-unavailable');
    expect(Object.keys((await g.conversation.get('alder')).quotes).length).toBe(quotesBefore);
    const added = (await g.history.list('alder')).slice(0, (await g.history.list('alder')).length - historyBefore);
    expect(added.map((h) => h.kind).sort()).toEqual(['refusal', 'request']);

    // Runway is seeded signed out: the same holds without any sign-out call.
    const runway = await g.tools.submit(
      req({ projectId: 'alder', role: 'visualisation', action: 'picture.generate', paid: { connectorId: 'runway', amountCents: 60, label: 'Finish' } }),
    );
    expect(refusalCode(runway)).toBe('connector-unavailable');

    // Signed in again, the waiting Quote can be accepted.
    await g.hub.signIn('higgsfield');
    expect((await g.decisions.acceptQuote(quoted.quoteId)).state).toBe('ran');
    expect((await g.projects.get('alder')).spendCents).toBe(spend + 60);
  });
});

describe('History is complete', () => {
  it('R14 declining a Quote writes one History entry naming it', async () => {
    const g = fresh();
    const out = await g.tools.submit(
      req({ role: 'visualisation', action: 'picture.generate', paid: { connectorId: 'higgsfield', amountCents: 41, label: 'Make a picture' } }),
    );
    if (out.status !== 'quoted') throw new Error(`expected quoted, got ${out.status}`);
    const before = await g.history.list('veranza');
    await g.decisions.declineQuote(out.quoteId);
    const after = await g.history.list('veranza');
    expect(after.length).toBe(before.length + 1);
    expect(after[0].summary).toContain(out.quoteId);
    expect(after[0].costCents).toBe(0);
  });

  it('R15 an unknown Typed Action and an unknown object are refused with a request and a refusal entry', async () => {
    const g = fresh();
    await expectRequestThenRefusal(g, 'veranza', () => g.tools.submit(req({ action: 'scene.explode' })), 'unknown-action');
    await expectRequestThenRefusal(
      g,
      'veranza',
      () => g.tools.submit(req({ role: 'material', action: 'material.assign', objectIds: ['obj-vz-9999'], values: { material: 'X' } })),
      'unknown-object',
    );
  });

  it('R16 a command of a switched-off Extension is refused until it is switched on', async () => {
    const g = fresh();
    const off = await g.tools.submit(command('maxrescue.memory-report'));
    expect(refusalCode(off)).toBe('extension-off');
    if (off.status === 'refused') expect(off.refusal.reason).toBe('MaxRescue is switched off in the Hub.');
    await g.hub.setExtensionEnabled('maxrescue', true);
    expect((await g.tools.submit(command('maxrescue.memory-report'))).status).toBe('done');
  });

  it('R17 a Standing Approval is stored only once its Change has finished applying', async () => {
    const g = fresh(20);
    const approving = g.decisions.approve('chg-0147', { standingApproval: true });
    for (let i = 0; i < 50 && (await g.tools.checkDecision('chg-0147')).state !== 'applying'; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
    expect((await g.tools.checkDecision('chg-0147')).state).toBe('applying');
    expect((await g.tools.submit(assignWall())).status).toBe('awaiting-decision');
    expect((await approving).state).toBe('awaiting-verdict');
    expect((await g.tools.submit(assignWall('Travertine_Veranza_03'))).status).toBe('applied-under-standing-approval');
  });

  it('R18 sending a Finish to the client twice writes one History entry', async () => {
    const g = fresh();
    const finish = (await g.pictures.list('veranza')).find((p) => p.label === 'finish' && !p.sentToClientAt)!;
    const before = (await g.history.list('veranza')).length;
    const first = await g.pictures.sendToClient(finish.id);
    const second = await g.pictures.sendToClient(finish.id);
    expect(second.sentToClientAt).toBe(first.sentToClientAt);
    const after = await g.history.list('veranza');
    expect(after.length).toBe(before + 1);
    expect(after.filter((e) => e.summary.includes(finish.title))).toHaveLength(1);
  });
});

describe('The Extension at the moment of approval', () => {
  it('R21 approve checks again that the Extension Command\'s Extension is switched on', async () => {
    const g = fresh();
    const change = await changeOf(g, await g.tools.submit(command('maxslim.slim-scene', WALL)));
    expect(change.state).toBe('awaiting-approval');
    const before = await Promise.all(WALL.map((id) => details(g, id)));

    await g.hub.setExtensionEnabled('maxslim', false);
    const error = await rejection(g.decisions.approve(change.id));
    expect(error.code).toBe('extension-off');
    const history = await g.history.list('veranza');
    expect(history[0]).toMatchObject({ kind: 'refusal', changeId: change.id });
    expect((await g.changes.get(change.id)).state).toBe('awaiting-approval');
    expect(await g.changes.record(change.id)).toBeNull();
    expect(await Promise.all(WALL.map((id) => details(g, id)))).toEqual(before);

    await g.hub.setExtensionEnabled('maxslim', true);
    expect((await g.decisions.approve(change.id)).state).toBe('awaiting-verdict');
  });
});

describe('The Project card follows the Guard', () => {
  it('R19 after Keep on chg-0147 the Project card says it was kept, at the clock time', async () => {
    const g = fresh();
    expect((await g.projects.get('veranza')).lastActivityText).toMatch(/waiting/);
    await g.decisions.approve('chg-0147');
    await g.decisions.keep('chg-0147');
    const project = await g.projects.get('veranza');
    expect(project.lastActivityText).not.toMatch(/waiting/i);
    expect(project.lastActivityText).toMatch(/kept/i);
    expect(project.lastActivityAt).toBe(NOW.toISOString());
  });
});
