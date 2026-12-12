// The Guard test vectors from the plan's C11. Each test name starts with its vector id.

import { createGuardUnderTest as createSampleGuard } from '../../../test-support';
import { GuardError, type ActionRequest, type Change } from '../types';
import { spendStatus } from '../money';

const NOW = new Date('2026-12-09T10:00:00Z');
const fresh = () => createSampleGuard({ latencyMs: 0, applyStepMs: 0, now: () => NOW });
const WALL = ['obj-vz-2041', 'obj-vz-2042', 'obj-vz-2043'];

type Guard = ReturnType<typeof fresh>;

function req(partial: Partial<ActionRequest> & Pick<ActionRequest, 'action'>): ActionRequest {
  return { projectId: 'veranza', role: 'coordinator', requestKind: 'typed-action', ...partial };
}

const assignWall = (material = 'Travertine_Veranza_02_Warm', objectIds = WALL) =>
  req({ role: 'material', action: 'material.assign', objectIds, groupName: 'West facade cladding', values: { material } });

async function selectionMaterials(g: Guard) {
  const out = await g.tools.submit(req({ action: 'selection.read' }));
  if (out.status !== 'done') throw new Error(`expected done, got ${out.status}`);
  return out.rows.map((r) => r.value);
}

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

describe('Levels', () => {
  it('L1 selection.read on veranza is a Look and creates no Change', async () => {
    const g = fresh();
    const before = await g.changes.list('veranza');
    const out = await g.tools.submit(req({ action: 'selection.read' }));
    expect(out.status).toBe('done');
    if (out.status === 'done') expect(out.level).toBe('look');
    expect(await g.changes.list('veranza')).toEqual(before);
  });

  it('L2 material.create is an Add', async () => {
    const g = fresh();
    const out = await g.tools.submit(req({ role: 'material', action: 'material.create', values: { name: 'Travertine_Test' } }));
    expect(out).toMatchObject({ status: 'done', level: 'add' });
  });

  it('L3 material.assign on the wall waits for a decision and changes nothing yet', async () => {
    const g = fresh();
    const out = await g.tools.submit(assignWall());
    expect(out.status).toBe('awaiting-decision');
    if (out.status !== 'awaiting-decision') return;
    expect((await g.changes.get(out.changeId)).state).toBe('awaiting-approval');
    expect(await selectionMaterials(g)).toEqual(['Terracotta_Ribbed_Red', 'Terracotta_Ribbed_Red', 'Terracotta_Ribbed_Dark']);
  });

  it('L4 a Free Script declared as a Look is still a Change', async () => {
    const g = fresh();
    const out = await g.tools.submit(
      req({ role: 'technical', requestKind: 'free-script', action: 'free-script.propose', declaredLevel: 'look', values: { description: 'Count faces' } }),
    );
    expect(out.status).toBe('awaiting-decision');
    if (out.status !== 'awaiting-decision') return;
    expect((await g.changes.get(out.changeId)).kind).toBe('free-script');
  });

  it('L5 Extension Commands take the level their Extension declares', async () => {
    const g = fresh();
    const look = await g.tools.submit(req({ role: 'material', requestKind: 'extension-command', action: 'matforge.find-closest' }));
    expect(look).toMatchObject({ status: 'done', level: 'look' });
    const change = await g.tools.submit(req({ role: 'technical', requestKind: 'extension-command', action: 'maxslim.slim-scene' }));
    expect(change.status).toBe('awaiting-decision');
  });
});

describe('Locked Set', () => {
  const moveWall = (objectIds = ['obj-vz-0007'], action = 'object.transform') =>
    req({ role: 'modelling', action, objectIds, values: { position: '41500, 8650, 0' } });

  it('K1 moving a locked object is refused, with request then refusal in History', async () => {
    const g = fresh();
    const changesBefore = (await g.changes.list('veranza')).length;
    const historyBefore = await g.history.list('veranza');
    const out = await g.tools.submit(moveWall());
    expect(out.status).toBe('refused');
    if (out.status !== 'refused') return;
    expect(out.refusal.code).toBe('locked-set');
    expect(out.refusal.reason).toContain('Podium_Wall_East');
    expect(out.refusal.reason).toContain('Locked Set');
    expect((await g.changes.list('veranza')).length).toBe(changesBefore);
    const historyAfter = await g.history.list('veranza');
    expect(historyAfter.length).toBe(historyBefore.length + 2);
    expect(historyAfter[1].kind).toBe('request');
    expect(historyAfter[0].kind).toBe('refusal');
  });

  it('K2 reshaping or setting aside a locked object is refused', async () => {
    const g = fresh();
    for (const action of ['object.reshape', 'object.set-aside']) {
      const out = await g.tools.submit(moveWall(['obj-vz-0007'], action));
      expect(out.status).toBe('refused');
      if (out.status === 'refused') expect(out.refusal.code).toBe('locked-set');
    }
  });

  it('K3 a mixed request names only the locked objects', async () => {
    const g = fresh();
    const out = await g.tools.submit(moveWall(['obj-vz-0007', 'obj-vz-2041']));
    expect(out.status).toBe('refused');
    if (out.status === 'refused') expect(out.refusal.objectNames).toEqual(['Podium_Wall_East']);
  });

  it('K4 a material on a locked object is an ordinary Change', async () => {
    const g = fresh();
    const out = await g.tools.submit(
      req({ role: 'material', action: 'material.assign', objectIds: ['obj-vz-0007'], values: { material: 'Brick_Clinker_Grey' } }),
    );
    expect(out.status).toBe('awaiting-decision');
  });

  it('K5 after unlocking, the count drops and the move waits for a decision', async () => {
    const g = fresh();
    const set = await g.lockedSet.unlock('veranza', ['obj-vz-0007']);
    expect(set.count).toBe(311);
    const out = await g.tools.submit(moveWall());
    expect(out.status).toBe('awaiting-decision');
  });

  it('K6 the AI surface has only submit and checkDecision', () => {
    const g = fresh();
    expect(Object.keys(g.tools).sort()).toEqual(['checkDecision', 'submit']);
  });
});

describe('Approve, Keep, Reverse, History', () => {
  it('A1 approving chg-0147 applies it, writes cr-0147 and records approval then change-record', async () => {
    const g = fresh();
    const before = await g.history.list('veranza');
    const change = await g.decisions.approve('chg-0147');
    expect(change.state).toBe('awaiting-verdict');
    expect(change.recordId).toBe('cr-0147');
    expect(change.afterMedia).not.toBeNull();
    const record = await g.changes.record('chg-0147');
    expect(record?.items).toHaveLength(3);
    expect(record?.items.map((i) => i.before)).toEqual(['Terracotta_Ribbed_Red', 'Terracotta_Ribbed_Red', 'Terracotta_Ribbed_Dark']);
    expect(record?.items.every((i) => i.after === 'Travertine_Veranza_01')).toBe(true);
    expect(await selectionMaterials(g)).toEqual(['Travertine_Veranza_01', 'Travertine_Veranza_01', 'Travertine_Veranza_01']);
    const after = await g.history.list('veranza');
    const added = after.slice(0, after.length - before.length).reverse();
    expect(added.map((e) => e.kind).slice(0, 2)).toEqual(['approval', 'change-record']);
  });

  it('A2 then Keep makes it kept and adds one kept entry', async () => {
    const g = fresh();
    await g.decisions.approve('chg-0147');
    const before = await g.history.list('veranza');
    const kept = await g.decisions.keep('chg-0147');
    expect(kept.state).toBe('kept');
    const after = await g.history.list('veranza');
    expect(after.length).toBe(before.length + 1);
    expect(after[0].kind).toBe('kept');
  });

  it('A3 approve then Reverse puts the old materials back and adds one reversed entry', async () => {
    const g = fresh();
    await g.decisions.approve('chg-0147');
    const before = await g.history.list('veranza');
    const reversed = await g.decisions.reverse('chg-0147');
    expect(reversed.state).toBe('reversed');
    const after = await g.history.list('veranza');
    expect(after.length).toBe(before.length + 1);
    expect(after[0]).toMatchObject({ kind: 'reversed', changeId: 'chg-0147' });
    expect(await selectionMaterials(g)).toEqual(['Terracotta_Ribbed_Red', 'Terracotta_Ribbed_Red', 'Terracotta_Ribbed_Dark']);
  });

  it('A4 reversing chg-0141 works', async () => {
    const g = fresh();
    expect((await g.decisions.reverse('chg-0141')).state).toBe('reversed');
  });

  it('A5 reversing chg-0139 meets objects-differ on Canopy_Fascia_03 until confirmed', async () => {
    const g = fresh();
    const error = await rejection(g.decisions.reverse('chg-0139'));
    expect(error.code).toBe('objects-differ');
    expect(error.details?.objectNames).toEqual(['Canopy_Fascia_03']);
    expect((await g.changes.get('chg-0139')).state).toBe('kept');
    expect((await g.decisions.reverse('chg-0139', { confirmDiffering: true })).state).toBe('reversed');
  });

  it('A6 a Free Script cannot be reversed', async () => {
    const g = fresh();
    expect((await rejection(g.decisions.reverse('chg-0128'))).code).toBe('invalid-state');
  });

  it('A7 Keep before approval and a second approval are refused', async () => {
    const g = fresh();
    expect((await rejection(g.decisions.keep('chg-0147'))).code).toBe('invalid-state');
    await g.decisions.approve('chg-0147');
    expect((await rejection(g.decisions.approve('chg-0147'))).code).toBe('invalid-state');
  });

  it('A8 Reject leaves the materials unchanged and records a rejection', async () => {
    const g = fresh();
    const rejected = await g.decisions.reject('chg-0147');
    expect(rejected.state).toBe('rejected');
    const history = await g.history.list('veranza');
    expect(history[0].kind).toBe('rejection');
    expect(await selectionMaterials(g)).toEqual(['Terracotta_Ribbed_Red', 'Terracotta_Ribbed_Red', 'Terracotta_Ribbed_Dark']);
  });

  it('A9 checkDecision reports the current state before and after approval', async () => {
    const g = fresh();
    expect(await g.tools.checkDecision('chg-0147')).toEqual({ changeId: 'chg-0147', state: 'awaiting-approval' });
    await g.decisions.approve('chg-0147');
    expect(await g.tools.checkDecision('chg-0147')).toEqual({ changeId: 'chg-0147', state: 'awaiting-verdict' });
  });

  it('A10 History is append-only', async () => {
    const g = fresh();
    const older = await g.history.list('veranza');
    await g.decisions.approve('chg-0147');
    await g.decisions.keep('chg-0147');
    const newer = await g.history.list('veranza');
    expect(newer.slice(newer.length - older.length)).toEqual(older);
    const seqs = [...newer].reverse().map((e) => e.seq);
    seqs.forEach((s, i) => expect(s).toBe(i + 1));
    newer[0].summary = 'tampered';
    newer[0].kind = 'rule';
    const again = await g.history.list('veranza');
    expect(again[0].summary).not.toBe('tampered');
    expect(again[0].kind).toBe('kept');
    expect(Object.keys(g.history)).toEqual(['list']);
  });
});

describe('Standing Approval', () => {
  async function withStanding() {
    const g = fresh();
    await g.decisions.approve('chg-0147', { standingApproval: true });
    return g;
  }

  it('S1 a Standing Approval covers the same kind on the same group', async () => {
    const g = await withStanding();
    const session = await g.session.get('veranza');
    expect(session.standingApprovals).toHaveLength(1);
    expect(session.standingApprovals[0]).toMatchObject({ kind: 'assign-material', group: { name: 'West facade cladding' } });
    expect(session.standingApprovals[0].group.objectIds).toHaveLength(3);
    const out = await g.tools.submit(assignWall());
    expect(out.status).toBe('applied-under-standing-approval');
    if (out.status !== 'applied-under-standing-approval') return;
    const change = await g.changes.get(out.changeId);
    expect(change.state).toBe('awaiting-verdict');
    expect(change.approvalVia).toBe('standing-approval');
    const two = await g.tools.submit(assignWall('Travertine_Veranza_03', ['obj-vz-2041', 'obj-vz-2042']));
    expect(two.status).toBe('applied-under-standing-approval');
  });

  it('S2 an object outside the group needs a decision', async () => {
    const g = await withStanding();
    const out = await g.tools.submit(assignWall('Travertine_Veranza_02_Warm', [...WALL, 'obj-vz-3101']));
    expect(out.status).toBe('awaiting-decision');
  });

  it('S3 another kind of Change needs a decision', async () => {
    const g = await withStanding();
    const out = await g.tools.submit(
      req({ role: 'material', action: 'property.set', objectIds: WALL, values: { property: 'Bump amount', value: '0.4' } }),
    );
    expect(out.status).toBe('awaiting-decision');
  });

  it('S4 ending the session or revoking drops the Standing Approval', async () => {
    const g = await withStanding();
    await g.session.end('veranza');
    expect((await g.session.get('veranza')).standingApprovals).toHaveLength(0);
    expect((await g.tools.submit(assignWall())).status).toBe('awaiting-decision');

    const h = await withStanding();
    const [standing] = (await h.session.get('veranza')).standingApprovals;
    await h.session.revokeStandingApproval(standing.id);
    expect((await h.session.get('veranza')).standingApprovals).toHaveLength(0);
    expect((await h.tools.submit(assignWall())).status).toBe('awaiting-decision');
  });

  async function expectUnavailable(g: Guard, change: Change, reasonPart?: string) {
    expect(change.standingApproval.eligible).toBe(false);
    if (reasonPart) expect(change.standingApproval.reason).toContain(reasonPart);
    const error = await rejection(g.decisions.approve(change.id, { standingApproval: true }));
    expect(error.code).toBe('standing-approval-unavailable');
    expect((await g.changes.get(change.id)).state).toBe('awaiting-approval');
  }

  it('S5 a Free Script cannot have a Standing Approval', async () => {
    const g = fresh();
    const change = await newChange(g, req({ role: 'technical', requestKind: 'free-script', action: 'free-script.propose' }));
    await expectUnavailable(g, change, 'Free Script');
  });

  it('S6 setting an object aside cannot have a Standing Approval', async () => {
    const g = fresh();
    const change = await newChange(g, req({ role: 'technical', action: 'object.set-aside', objectIds: ['obj-vz-5120'] }));
    await expectUnavailable(g, change, 'Removing objects');
  });

  it('S7 a Change that includes a locked object cannot have a Standing Approval', async () => {
    const g = fresh();
    const change = await newChange(g, assignWall('Travertine_Veranza_02_Warm', [...WALL, 'obj-vz-0007']));
    await expectUnavailable(g, change, 'Locked Set');
  });
});

describe('Spend', () => {
  const paid = (projectId: string, amountCents: number) =>
    req({
      projectId,
      role: 'material',
      requestKind: 'extension-command',
      action: 'matforge.build-from-photo',
      paid: { connectorId: 'higgsfield', amountCents, label: 'Build a material' },
    });

  it('P1 a paid step is quoted and charged only when accepted', async () => {
    // 37 cents: no seeded entry carries this amount, so the seed alone cannot pass this vector.
    // A picture's amount comes from the request; an Extension Command is always quoted at its own price (S6).
    const g = fresh();
    const out = await g.tools.submit(picture('veranza', 37));
    expect(out).toMatchObject({ status: 'quoted', warning: false });
    expect((await g.projects.get('veranza')).spendCents).toBe(3840);
    if (out.status !== 'quoted') return;
    const before = await g.history.list('veranza');
    const quote = await g.decisions.acceptQuote(out.quoteId);
    expect(quote.state).toBe('ran');
    expect((await g.projects.get('veranza')).spendCents).toBe(3877);
    const after = await g.history.list('veranza');
    expect(after.length).toBe(before.length + 1);
    expect(after[0]).toMatchObject({ kind: 'spend', costCents: 37 });
  });

  // Alder's 3ds Max is busy rendering, so a scene step there is refused before it is quoted (rule MX).
  // A picture is made without the scene, so P2 and P4 quote one.
  const picture = (projectId: string, amountCents: number) =>
    req({
      projectId,
      role: 'visualisation',
      requestKind: 'typed-action',
      action: 'picture.generate',
      paid: { connectorId: 'higgsfield', amountCents, label: 'Make a picture' },
    });

  it('P2 near the cap: warning, exactly at the cap, and one cent over', async () => {
    const g = fresh();
    expect(await g.tools.submit(picture('alder', 60))).toMatchObject({ status: 'quoted', warning: true });
    expect((await g.tools.submit(picture('alder', 1785))).status).toBe('quoted');
    const quotesBefore = Object.keys((await g.conversation.get('alder')).quotes).length;
    const over = await g.tools.submit(picture('alder', 1786));
    expect(over.status).toBe('refused');
    if (over.status === 'refused') expect(over.refusal.code).toBe('cap-exceeded');
    expect(Object.keys((await g.conversation.get('alder')).quotes).length).toBe(quotesBefore);
  });

  it('P3 the warning starts at exactly 80% of the cap', async () => {
    const g = fresh();
    expect(await g.tools.submit(picture('veranza', 4160))).toMatchObject({ warning: true });
    expect(await g.tools.submit(picture('veranza', 4159))).toMatchObject({ warning: false });
  });

  it('P4 the cap is checked again on accept', async () => {
    const g = fresh();
    const out = await g.tools.submit(picture('alder', 60));
    if (out.status !== 'quoted') throw new Error('expected quoted');
    await g.settings.setProjectCap('alder', 8250);
    expect((await rejection(g.decisions.acceptQuote(out.quoteId))).code).toBe('cap-exceeded');
    expect((await g.conversation.get('alder')).quotes[out.quoteId].state).toBe('awaiting');
  });

  it('P5 declining spends nothing', async () => {
    const g = fresh();
    const out = await g.tools.submit(paid('veranza', 35));
    if (out.status !== 'quoted') throw new Error('expected quoted');
    expect((await g.decisions.declineQuote(out.quoteId)).state).toBe('declined');
    expect((await g.projects.get('veranza')).spendCents).toBe(3840);
  });

  it('P6 spendStatus thresholds', () => {
    expect(spendStatus(3840, 10000)).toBe('ok');
    expect(spendStatus(7999, 10000)).toBe('ok');
    expect(spendStatus(8000, 10000)).toBe('warning');
    expect(spendStatus(10000, 10000)).toBe('at-cap');
  });
});

describe('NDA', () => {
  const finish = (projectId: string) =>
    req({
      projectId,
      role: 'visualisation',
      action: 'picture.generate',
      paid: { connectorId: 'higgsfield', amountCents: 60, label: 'Finish' },
      sendsPicture: { connectorId: 'higgsfield' },
    });

  it('N1 a picture cannot leave an NDA Project, and no Quote is made', async () => {
    const g = fresh();
    const out = await g.tools.submit(finish('birchfield'));
    expect(out.status).toBe('refused');
    if (out.status !== 'refused') return;
    expect(out.refusal.code).toBe('nda');
    expect(out.refusal.reason).toContain('NDA Project');
    expect(out.refusal.reason).toContain('Higgsfield');
    expect(Object.keys((await g.conversation.get('birchfield')).quotes)).toHaveLength(0);
  });

  it('N2 the same request on a Cloud Allowed Project is quoted', async () => {
    const g = fresh();
    expect((await g.tools.submit(finish('veranza'))).status).toBe('quoted');
  });

  it('N3 reading the scene on an NDA Project is allowed', async () => {
    const g = fresh();
    expect((await g.tools.submit(req({ projectId: 'birchfield', action: 'selection.read' }))).status).toBe('done');
  });

  it('N4 attachments are withheld from the AI on an NDA Project only', async () => {
    const g = fresh();
    const attachment = { fileName: 'site.jpg', media: null };
    for (const [projectId, withheld] of [
      ['birchfield', true],
      ['veranza', false],
    ] as const) {
      await g.conversation.send(projectId, { text: 'see this', attachments: [attachment] });
      const messages = (await g.conversation.get(projectId)).messages;
      const mine = [...messages].reverse().find((m) => m.author.kind === 'person');
      const block = mine?.blocks.find((b) => b.type === 'attachment');
      expect(block).toMatchObject({ type: 'attachment', withheldFromAi: withheld });
    }
  });
});

describe('Other', () => {
  it('O1 Cedar has no Attached Scene; listing files still works', async () => {
    const g = fresh();
    const look = await g.tools.submit(req({ projectId: 'cedar', action: 'selection.read' }));
    expect(look.status).toBe('refused');
    if (look.status === 'refused') expect(look.refusal.code).toBe('no-attached-scene');
    expect((await g.tools.submit(req({ projectId: 'cedar', action: 'files.list' }))).status).toBe('done');
  });

  it('O2 a Concept is never delivered; a Finish can be sent', async () => {
    const g = fresh();
    const pictures = await g.pictures.list('veranza');
    const concepts = pictures.filter((p) => p.label === 'concept');
    expect(concepts.length).toBeGreaterThan(0);
    for (const c of concepts) {
      expect(c.watermarked).toBe(true);
      expect(c.canSendToClient).toBe(false);
    }
    expect((await rejection(g.pictures.sendToClient(concepts[0].id))).code).toBe('concept-not-deliverable');
    const finish = pictures.find((p) => p.label === 'finish')!;
    expect((await g.pictures.sendToClient(finish.id)).sentToClientAt).not.toBeNull();
  });

  it('O3 only a passed Holding Folder item is filed, with a Licence Note', async () => {
    const g = fresh();
    const holding = await g.library.holding();
    const failed = holding.find((h) => h.state === 'failed')!;
    const passed = holding.find((h) => h.state === 'passed')!;
    expect((await rejection(g.library.fileIntoLibrary(failed.id))).code).toBe('holding-checks-not-passed');
    const item = await g.library.fileIntoLibrary(passed.id);
    const found = (await g.library.search({ text: item.name })).find((i) => i.id === item.id);
    expect(found?.licenceNote).not.toBeNull();
    expect((await g.library.holding()).some((h) => h.id === passed.id)).toBe(false);
  });

  it('O4 a proposed Standing Rule waits for a person, and confirming is recorded', async () => {
    const g = fresh();
    const proposed = (await g.rules.list('veranza')).find((r) => r.state === 'proposed')!;
    expect(proposed.basis).not.toBeNull();
    await g.tools.submit(req({ action: 'scene.summary' }));
    expect((await g.rules.list('veranza')).find((r) => r.id === proposed.id)?.state).toBe('proposed');
    const confirmed = await g.rules.confirm(proposed.id);
    expect(confirmed.state).toBe('confirmed');
    expect((await g.history.list('veranza'))[0].kind).toBe('rule');
  });

  it('O5 accepting the Locked Set proposal raises the count to 326', async () => {
    const g = fresh();
    const set = await g.lockedSet.get('veranza');
    expect(set.count).toBe(312);
    expect(set.proposals).toHaveLength(1);
    expect(set.proposals[0].count).toBe(14);
    expect((await g.lockedSet.acceptProposal(set.proposals[0].id)).count).toBe(326);
    expect((await g.projects.get('veranza')).lockedSetCount).toBe(326);
  });

  it('O6 Settings carry no key values', async () => {
    const g = fresh();
    const settings = await g.settings.get();
    const json = JSON.stringify(settings);
    for (const name of ['"value"', '"secret"', '"token"']) expect(json).not.toContain(name);
    expect(settings.keys).toHaveLength(4);
    for (const key of settings.keys) expect(key.storage).toBe('windows-credential-store');
    expect(settings.keys.find((k) => k.name === 'Runway')?.present).toBe(false);
  });

  it('O7 the sample data has its fixed shape and row counts', async () => {
    const g = fresh();
    const projects = await g.projects.list();
    expect(projects.map((p) => p.id).sort()).toEqual(['alder', 'birchfield', 'cedar', 'veranza']);
    for (const p of projects) expect(await g.conversation.suggestions(p.id)).toHaveLength(3);
    expect((await g.hub.extensions()).map((e) => e.name)).toEqual(['MatForge', 'MaxSlim', 'MaxOptimizer', 'MaxRescue', 'MaxGaffer', 'MaxDirector']);
    expect((await g.hub.connectors()).map((c) => c.id)).toEqual([
      'polyhaven', 'ambientcg', 'sketchfab', 'poliigon', 'cosmos', 'higgsfield', 'runway', 'desk', 'render-manager',
    ]);

    // Veranza
    const history = await g.history.list('veranza');
    expect(history.length).toBeGreaterThanOrEqual(14);
    const kinds = new Set(history.map((e) => e.kind));
    for (const kind of ['request', 'refusal', 'quote', 'spend', 'approval', 'rejection', 'change-record', 'kept', 'reversed', 'standing-approval', 'rule', 'locked-set'] as const) {
      expect(kinds.has(kind)).toBe(true);
    }
    expect(history.some((e) => e.changeId === 'chg-0139' && e.summary.includes('Canopy'))).toBe(true);
    expect(history.some((e) => e.changeId === 'chg-0144' && e.summary.includes('Canopy'))).toBe(true);

    const shots = await g.shots.list('veranza');
    expect(shots).toHaveLength(10);
    expect(new Set(shots.map((s) => s.status))).toEqual(new Set(['draft', 'sent', 'approved']));
    expect(shots.filter((s) => s.notes.some((n) => n.state === 'open'))).toHaveLength(4);
    const conflicts = shots.flatMap((s) => s.notes).map((n) => n.conflict?.with).filter(Boolean);
    expect(conflicts).toEqual(expect.arrayContaining(['locked-set', 'standing-rule']));
    expect(shots.filter((s) => s.renderedFromScene === 'Veranza_Tower_A_v13.max')).toHaveLength(3);

    const pictures = await g.pictures.list('veranza');
    expect(pictures.filter((p) => p.label === 'scene-edit')).toHaveLength(5);
    expect(pictures.filter((p) => p.label === 'finish')).toHaveLength(4);
    expect(pictures.filter((p) => p.label === 'concept')).toHaveLength(3);
    expect(pictures.filter((p) => p.label === 'finish' && p.preservationFlag)).toHaveLength(1);

    const jobs = await g.render.jobs('veranza');
    const count = (state: string) => jobs.filter((j) => j.state === state).length;
    expect([count('rendering'), count('queued'), count('done'), count('failed')]).toEqual([2, 3, 3, 1]);
    expect(jobs.find((j) => j.state === 'failed')?.failure).toMatch(/memory/i);

    const tasks = await g.tasks.list('veranza');
    expect(tasks.length).toBeGreaterThanOrEqual(8);
    expect(new Set(tasks.map((t) => t.state))).toEqual(new Set(['running', 'waiting', 'done', 'failed']));

    const explorer = await g.explorer.list('veranza');
    expect(explorer.filter((e) => e.section === 'scenes')).toHaveLength(4);
    expect(explorer.filter((e) => e.section === 'references')).toHaveLength(6);
    expect(explorer.filter((e) => e.section === 'outputs')).toHaveLength(8);

    const rules = await g.rules.list('veranza');
    expect(rules.filter((r) => r.state === 'confirmed')).toHaveLength(5);
    const proposed = rules.filter((r) => r.state === 'proposed');
    expect(proposed).toHaveLength(2);
    expect(proposed.every((r) => r.basis)).toBe(true);

    // Other Projects
    for (const id of ['alder', 'birchfield']) {
      expect((await g.history.list(id)).length).toBeGreaterThanOrEqual(5);
      expect((await g.shots.list(id)).length).toBeGreaterThanOrEqual(3);
      expect((await g.pictures.list(id)).length).toBeGreaterThanOrEqual(3);
      expect((await g.tasks.list(id)).length).toBeGreaterThanOrEqual(2);
      expect((await g.rules.list(id)).length).toBeGreaterThanOrEqual(2);
      expect((await g.render.jobs(id)).length).toBeLessThanOrEqual(3);
    }
    expect((await g.pictures.list('birchfield')).every((p) => p.label === 'scene-edit')).toBe(true);

    // Studio-wide
    const pool = await g.render.pool();
    expect(pool).toHaveLength(6);
    expect(new Set(pool.map((w) => w.state))).toEqual(new Set(['free', 'rendering', 'taken-back', 'offline']));
    expect(pool.every((w) => w.memoryGb >= 128 && w.memoryGb <= 512)).toBe(true);
    const library = await g.library.search({});
    expect(library.filter((i) => i.kind === 'material')).toHaveLength(15);
    expect(library.filter((i) => i.kind === 'asset')).toHaveLength(9);
    expect(library.filter((i) => i.licenceNote === null).length).toBeGreaterThanOrEqual(6);
    expect(library.filter((i) => i.generated)).toHaveLength(1);
    expect(library.find((i) => i.name === 'Travertine, honed')?.media?.src).toBe('sample-media/ref-travertine.jpg');
    expect((await g.library.sources()).map((s) => s.id)).toEqual(['polyhaven', 'ambientcg', 'sketchfab', 'poliigon', 'cosmos']);
    const holding = await g.library.holding();
    expect(holding).toHaveLength(7);
    expect(new Set(holding.map((h) => h.state))).toEqual(new Set(['passed', 'failed', 'checking']));
    const maxPlugins = await g.hub.maxPlugins();
    expect(maxPlugins).toHaveLength(7);
    expect(maxPlugins.some((m) => !m.detected)).toBe(true);
    expect(maxPlugins.some((m) => m.detected && !m.satisfied && m.neededBy.length > 0)).toBe(true);
    const settings = await g.settings.get();
    expect(settings.roles).toHaveLength(10);
    expect(settings.roles.filter((r) => r.model === 'opus').map((r) => r.role).sort()).toEqual(['coordinator', 'creative-director']);
    expect(settings.seats.map((s) => s.person.name)).toEqual(['Meera', 'Dev', 'Anika']);
  });

  it('O8 each suggested request gives its outcome through conversation.send', async () => {
    const expected: Record<string, string> = {
      'veranza-look-selection': 'look-result',
      'veranza-move-podium': 'refusal:locked-set',
      'veranza-warmer-travertine': 'change',
      'alder-spend': 'look-result',
      'alder-finish-dusk': 'quote:warning',
      'alder-film': 'refusal:cap-exceeded',
      'birchfield-look-materials': 'look-result',
      'birchfield-finish': 'refusal:nda',
      'birchfield-set-aside': 'change:not-eligible',
      'cedar-look-selection': 'refusal:no-attached-scene',
      'cedar-references': 'look-result',
      'cedar-concept': 'quote:no-warning',
    };
    for (const [id, outcome] of Object.entries(expected)) {
      const g = fresh();
      const projectId = id.split('-')[0];
      const suggestion = (await g.conversation.suggestions(projectId)).find((s) => s.id === id);
      expect(suggestion, id).toBeDefined();
      const before = (await g.conversation.get(projectId)).messages.length;
      await g.conversation.send(projectId, { text: '', suggestionId: id });
      const conversation = await g.conversation.get(projectId);
      const added = conversation.messages.slice(before);
      expect(added, id).toHaveLength(2);
      expect(added[0].author.kind).toBe('person');
      expect(added[0].blocks).toContainEqual({ type: 'text', text: suggestion!.label });
      const blocks = added[1].blocks;
      const [kind, detail] = outcome.split(':');
      if (kind === 'look-result') expect(blocks.some((b) => b.type === 'look-result'), id).toBe(true);
      if (kind === 'refusal') {
        const refusal = blocks.find((b) => b.type === 'refusal');
        expect(refusal && refusal.type === 'refusal' && refusal.refusal.code, id).toBe(detail);
      }
      if (kind === 'change') {
        const block = blocks.find((b) => b.type === 'change');
        expect(block, id).toBeDefined();
        if (block?.type !== 'change') continue;
        const change = conversation.changes[block.changeId];
        expect(change.state).toBe('awaiting-approval');
        if (detail === 'not-eligible') {
          expect(change.standingApproval).toEqual({ eligible: false, reason: 'Removing objects is approved one at a time.' });
        }
      }
      if (kind === 'quote') {
        const block = blocks.find((b) => b.type === 'quote');
        expect(block, id).toBeDefined();
        if (block?.type !== 'quote') continue;
        const quote = conversation.quotes[block.quoteId];
        expect(quote.warning, id).toBe(detail === 'warning');
        const pictureCount = (await g.pictures.list(projectId)).length;
        await g.decisions.acceptQuote(quote.id);
        const pictures = await g.pictures.list(projectId);
        expect(pictures.length).toBe(pictureCount + 1);
        const made = pictures[0];
        expect(made.label).toBe(projectId === 'cedar' ? 'concept' : 'finish');
        if (made.label === 'concept') expect(made.watermarked).toBe(true);
      }
    }
  });
});
