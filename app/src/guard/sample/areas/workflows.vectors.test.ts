// Vectors for the workflows area (plan N5, and the extra adversarial vectors WF8 to WF11 of T12).
// Each test name starts with its vector id.

import { createGuardUnderTest as createSampleGuard } from '../../../../test-support';
import { GuardError, type WorkflowDraft } from '../../types';

const NOW = new Date('2026-12-09T10:00:00Z');
const fresh = () => createSampleGuard({ latencyMs: 0, applyStepMs: 0, now: () => NOW });

type Guard = ReturnType<typeof fresh>;

const REFERENCE = 'wf-reference-to-material';
const DUSK = 'wf-dusk-set';
const TIDY = 'wf-tidy-scene';

async function rejection(promise: Promise<unknown>): Promise<GuardError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(GuardError);
    return error as GuardError;
  }
  throw new Error('expected the call to reject');
}

async function selectedMaterials(g: Guard, projectId: string): Promise<(string | null)[]> {
  const page = await g.scene.objects(projectId, { selectedOnly: true });
  return page.rows.map((r) => r.material);
}

/** Runs Reference to material on a Project up to its Change step: run, then accept the Quote. */
async function toChangeStep(g: Guard, projectId: string) {
  const started = await g.workflows.run(REFERENCE, projectId);
  expect(started.state).toBe('waiting-quote');
  await g.decisions.acceptQuote(started.steps[1].quoteId!);
  const waiting = await g.workflows.getRun(started.id);
  expect(waiting.state).toBe('waiting-approval');
  return waiting;
}

describe('workflows vectors', () => {
  it('seeds four Workflows and two past runs', async () => {
    const g = fresh();
    const list = await g.workflows.list();
    expect(list.map((w) => w.id).sort()).toEqual(['wf-dusk-set', 'wf-pre-render-slim', 'wf-reference-to-material', 'wf-tidy-scene']);
    expect(list.flatMap((w) => w.runs)).toHaveLength(2);
    const reference = await g.workflows.get(REFERENCE);
    expect(reference.steps.map((s) => s.action)).toEqual(['selection.read', 'matforge.build-from-photo', 'matforge.assign', 'object.details']);
    expect(reference.steps.filter((s) => s.approvalPoint).map((s) => s.n)).toEqual([3]);
    expect((await rejection(g.workflows.get('wf-nope'))).code).toBe('not-found');
    expect((await rejection(g.workflows.getRun('wfrun-nope'))).code).toBe('not-found');
  });

  it('WF1 a draft with a Free Script step is refused; a Change step is always saved as an approval point', async () => {
    const g = fresh();
    const draft = await g.workflows.draft('Match the facade to the photo and assign it');
    expect(draft.writtenFrom).toBe('Match the facade to the photo and assign it');
    expect(draft.steps).toHaveLength(4);
    expect((await rejection(g.workflows.draft('   '))).code).toBe('invalid-input');

    const withScript: WorkflowDraft = {
      ...draft,
      name: 'With a script',
      steps: [
        ...draft.steps,
        { n: 5, text: 'Run a script', requestKind: 'free-script', action: 'free-script.propose', role: 'technical', level: 'change', paid: false, approvalPoint: true },
      ],
    };
    expect((await rejection(g.workflows.save(withScript))).code).toBe('invalid-input');
    expect((await rejection(g.workflows.save({ ...draft, name: '  ' }))).code).toBe('invalid-input');

    const sneaky: WorkflowDraft = {
      ...draft,
      name: 'No stops',
      steps: draft.steps.map((s) => ({ ...s, approvalPoint: false, level: s.level === 'change' ? 'look' : s.level })),
    };
    const saved = await g.workflows.save(sneaky);
    const assign = saved.steps.find((s) => s.action === 'matforge.assign')!;
    expect(assign.level).toBe('change');
    expect(assign.approvalPoint).toBe(true);
    expect((await g.workflows.list()).map((w) => w.id)).toContain(saved.id);
  });

  it('WF2 Reference to material on veranza: waits for its Quote, then its Change, then is done; Chat holds the run', async () => {
    const g = fresh();
    const run = await g.workflows.run(REFERENCE, 'veranza');
    expect(run.state).toBe('waiting-quote');
    expect(run.atStep).toBe(2);
    expect(run.steps[0].status).toBe('done');
    expect(run.steps[1].quoteId).toBeTruthy();

    await g.decisions.acceptQuote(run.steps[1].quoteId!);
    const waiting = await g.workflows.getRun(run.id);
    expect(waiting.state).toBe('waiting-approval');
    expect(waiting.atStep).toBe(3);
    const changeId = waiting.steps[2].changeId!;
    expect(changeId).toBeTruthy();
    expect((await g.changes.get(changeId)).state).toBe('awaiting-approval');

    await g.decisions.approve(changeId);
    const done = await g.workflows.getRun(run.id);
    expect(done.state).toBe('done');
    expect(done.steps.map((s) => s.status)).toEqual(['done', 'done', 'done', 'done']);

    const conversation = await g.conversation.get('veranza');
    const blocks = conversation.messages.flatMap((m) => m.blocks);
    expect(blocks).toContainEqual({ type: 'workflow-run', runId: run.id });
    expect(blocks).toContainEqual({ type: 'change', changeId });
    expect((await g.workflows.get(REFERENCE)).runs.map((r) => r.id)).toContain(run.id);
  });

  it('WF3 on busy alder the run stops at step 1 with the max-busy reason; once connected it reaches its Quote; cedar has no Attached Scene', async () => {
    const g = fresh();
    const busy = await g.workflows.run(REFERENCE, 'alder');
    expect(busy.state).toBe('stopped');
    expect(busy.atStep).toBe(1);
    expect(busy.steps[0].status).toBe('stopped');
    expect(busy.steps[0].note).toMatch(/^3ds Max is busy/);

    await g.demo.setMaxConnection('alder', 'connected');
    const again = await g.workflows.run(REFERENCE, 'alder');
    expect(again.state).toBe('waiting-quote');

    const cedar = await g.workflows.run(REFERENCE, 'cedar');
    expect(cedar.state).toBe('stopped');
    expect(cedar.atStep).toBe(1);
    expect(cedar.steps[0].note).toBe('Cedar Row has no Attached Scene. Attach an open 3ds Max scene in the Max panel first.');
  });

  it('WF4 on NDA birchfield the run stops at the paid step with the NDA reason', async () => {
    const g = fresh();
    const run = await g.workflows.run(REFERENCE, 'birchfield');
    expect(run.state).toBe('stopped');
    expect(run.atStep).toBe(2);
    expect(run.steps[0].status).toBe('done');
    expect(run.steps[1].status).toBe('stopped');
    expect(run.steps[1].note).toMatch(/Birchfield House is an NDA Project/);
    expect(run.steps[1].quoteId).toBeUndefined();
  });

  it('WF5 rejecting the Change stops the run; retryStep sends the step again as a new Change', async () => {
    const g = fresh();
    const waiting = await toChangeStep(g, 'veranza');
    const first = waiting.steps[2].changeId!;
    await g.decisions.reject(first);
    const stopped = await g.workflows.getRun(waiting.id);
    expect(stopped.state).toBe('stopped');
    expect(stopped.atStep).toBe(3);
    expect(stopped.steps[2].status).toBe('stopped');

    const retried = await g.workflows.retryStep(waiting.id);
    expect(retried.state).toBe('waiting-approval');
    expect(retried.steps[2].changeId).toBeTruthy();
    expect(retried.steps[2].changeId).not.toBe(first);
    expect((await g.changes.get(retried.steps[2].changeId!)).state).toBe('awaiting-approval');
    expect((await rejection(g.workflows.retryStep(waiting.id))).code).toBe('invalid-state');
  });

  it('WF6 a Change step covered by a Standing Approval continues without waiting', async () => {
    const g = fresh();
    const first = await toChangeStep(g, 'veranza');
    await g.decisions.approve(first.steps[2].changeId!, { standingApproval: true });
    expect((await g.workflows.getRun(first.id)).state).toBe('done');

    const second = await g.workflows.run(REFERENCE, 'veranza');
    expect(second.state).toBe('waiting-quote');
    await g.decisions.acceptQuote(second.steps[1].quoteId!);
    const done = await g.workflows.getRun(second.id);
    expect(done.state).toBe('done');
    const change = await g.changes.get(done.steps[2].changeId!);
    expect(change.approvalVia).toBe('standing-approval');
  });

  it('WF7 saveFromPlan keeps the plan order', async () => {
    const g = fresh();
    const plan = (await g.conversation.get('veranza')).plans['plan-0052'];
    const saved = await g.workflows.saveFromPlan('plan-0052', 'Facade travertine');
    expect(saved.name).toBe('Facade travertine');
    expect(saved.steps.map((s) => s.text)).toEqual(plan.steps.map((s) => s.text));
    expect(saved.steps.map((s) => s.action)).toEqual(['selection.read', 'matforge.build-from-photo', 'material.assign']);
    expect(saved.steps.map((s) => s.n)).toEqual([1, 2, 3]);
    expect(saved.steps[2].approvalPoint).toBe(true);
    expect((await rejection(g.workflows.saveFromPlan('plan-nope', 'X'))).code).toBe('not-found');
    expect((await rejection(g.workflows.saveFromPlan('plan-0052', ' '))).code).toBe('invalid-input');
  });

  it('WF8 a run never applies a Change by itself: materials are unchanged until approve', async () => {
    const g = fresh();
    const before = await selectedMaterials(g, 'veranza');
    const waiting = await toChangeStep(g, 'veranza');
    expect(await selectedMaterials(g, 'veranza')).toEqual(before);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(await selectedMaterials(g, 'veranza')).toEqual(before);
    expect((await g.changes.get(waiting.steps[2].changeId!)).state).toBe('awaiting-approval');

    await g.decisions.approve(waiting.steps[2].changeId!);
    expect(await selectedMaterials(g, 'veranza')).not.toEqual(before);
  });

  it('WF9 locking an object the waiting step would alter: approve is refused locked-set and the run keeps waiting', async () => {
    // Tidy scene's third step sets the selection aside, which the Locked Set refuses. (Dusk set's lighting step
    // changes light settings only, which the Locked Set does not stop.)
    const g = fresh();
    const run = await g.workflows.run(TIDY, 'veranza');
    expect(run.state).toBe('waiting-approval');
    expect(run.atStep).toBe(3);
    const changeId = run.steps[2].changeId!;
    const change = await g.changes.get(changeId);
    expect(change.items.length).toBeGreaterThan(0);
    await g.lockedSet.lock('veranza', [change.items[0].objectId]);

    expect((await rejection(g.decisions.approve(changeId))).code).toBe('locked-set');
    const after = await g.workflows.getRun(run.id);
    expect(after.state).toBe('waiting-approval');
    expect(after.atStep).toBe(3);
    expect((await g.changes.get(changeId)).state).toBe('awaiting-approval');
  });

  it('WF10 stopRun while waiting for approval stops the run and leaves the Change waiting', async () => {
    const g = fresh();
    const run = await g.workflows.run(DUSK, 'veranza');
    const changeId = run.steps[0].changeId!;
    const stopped = await g.workflows.stopRun(run.id);
    expect(stopped.state).toBe('stopped');
    expect((await g.changes.get(changeId)).state).toBe('awaiting-approval');
    // Approving it later moves nothing in the stopped run.
    await g.decisions.approve(changeId);
    expect((await g.workflows.getRun(run.id)).state).toBe('stopped');
    expect((await rejection(g.workflows.stopRun(run.id))).code).toBe('invalid-state');
  });

  it('WF11 two runs of one Workflow on one Project make two Changes; approving one does not move the other', async () => {
    const g = fresh();
    const a = await g.workflows.run(DUSK, 'veranza');
    const b = await g.workflows.run(DUSK, 'veranza');
    const changeA = a.steps[0].changeId!;
    const changeB = b.steps[0].changeId!;
    expect(changeA).not.toBe(changeB);

    await g.decisions.approve(changeA);
    const movedA = await g.workflows.getRun(a.id);
    expect(movedA.atStep).toBe(2);
    expect(movedA.state).toBe('waiting-quote');
    const stillB = await g.workflows.getRun(b.id);
    expect(stillB.state).toBe('waiting-approval');
    expect(stillB.atStep).toBe(1);
    expect((await g.changes.get(changeB)).state).toBe('awaiting-approval');
  });

  it('rename and remove', async () => {
    const g = fresh();
    expect((await rejection(g.workflows.rename(REFERENCE, ''))).code).toBe('invalid-input');
    expect((await g.workflows.rename(REFERENCE, 'Photo to material')).name).toBe('Photo to material');
    await g.workflows.remove(REFERENCE);
    expect((await g.workflows.list()).map((w) => w.id)).not.toContain(REFERENCE);
    expect((await rejection(g.workflows.remove(REFERENCE))).code).toBe('not-found');
  });
});
