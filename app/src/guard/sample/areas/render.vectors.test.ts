// Vectors for the render area (T9): the plan against the Pool, the pre-render check before a submit, new jobs in
// folders of their own, the job sheet, outputs, settings advice and Vantage.

import { createGuardUnderTest as createSampleGuard } from '../../../../test-support';
import { GuardError, type RenderInput } from '../../types';

const NOW = new Date('2026-12-09T10:00:00Z');
const fresh = () => createSampleGuard({ latencyMs: 0, applyStepMs: 0, now: () => NOW });
type Guard = ReturnType<typeof fresh>;

const THREE: RenderInput = { cameras: ['C01', 'C02', 'C03'], resolution: '5120 × 2880', when: 'tonight' };

async function rejection(promise: Promise<unknown>): Promise<GuardError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(GuardError);
    return error as GuardError;
  }
  throw new Error('expected the call to reject');
}

/** Runs the pre-render check on veranza and settles its one problem: fixed and approved, or ignored with a note. */
async function passPreRender(g: Guard, how: 'fix' | 'ignore') {
  const check = await g.scene.runCheck('veranza', 'pre-render');
  const problem = check.findings.find((f) => f.severity === 'problem');
  if (!problem) throw new Error('no problem finding');
  if (how === 'ignore') {
    await g.scene.ignore(problem.id, 'The v13 folder is fine for this test.');
  } else {
    const outcome = await g.scene.fix(problem.id);
    if (outcome.status !== 'awaiting-decision') throw new Error(`fix gave ${outcome.status}`);
    await g.decisions.approve(outcome.changeId);
  }
  const latest = (await g.scene.checks('veranza')).find((c) => c.kind === 'pre-render');
  expect(latest?.passes).toBe(true);
}

describe('render area', () => {
  it('cameras lists every camera of the Project, and none on cedar', async () => {
    const g = fresh();
    const cameras = await g.render.cameras('veranza');
    expect(cameras).toEqual(['C01', 'C02', 'C03', 'C04', 'C05', 'C06', 'C07', 'C08', 'C09', 'C10']);
    expect(await g.render.cameras('cedar')).toEqual([]);
    expect((await rejection(g.render.cameras('nowhere'))).code).toBe('not-found');
  });

  it('RN1 plan of three cameras: eligible and not eligible cover the whole Pool, each one not eligible with a reason', async () => {
    const g = fresh();
    const plan = await g.render.plan('veranza', THREE);
    const pool = await g.render.pool();
    const ids = [...plan.eligible.map((w) => w.workstationId), ...plan.notEligible.map((w) => w.workstationId)].sort();
    expect(ids).toEqual(pool.map((w) => w.id).sort());
    expect(plan.notEligible.length).toBeGreaterThan(0);
    expect(plan.eligible.length).toBeGreaterThan(0);
    for (const row of plan.notEligible) expect(row.reason.trim().length).toBeGreaterThan(0);
    // Offline and taken back never qualify; a free machine with enough memory does.
    expect(plan.notEligible.map((w) => w.workstationId)).toEqual(expect.arrayContaining(['ws-01', 'ws-05']));
    expect(plan.eligible.map((w) => w.workstationId)).toContain('ws-06');
    expect(plan.memoryNeedGb).toBe(110);
    expect(plan.notEligible.find((w) => w.workstationId === 'ws-02')?.reason).toMatch(/68 GB free/);
    expect(plan.preRender).toEqual({ ranAt: null, passes: false, openProblems: 0 });
    expect(plan.outputFolders).toHaveLength(3);
    expect(new Set(plan.outputFolders).size).toBe(3);
    expect(plan.frozenCopy).toMatch(/Veranza_Tower_A_v14_frozen_\d+\.max$/);
    expect(plan.licences.note).toBe("Render licence counting waits for Chaos's written answer.");
    expect(plan.estimate.hours).toBeGreaterThan(0);
  });

  it('RN1 a larger size needs more memory, and a camera outside the scene is refused', async () => {
    const g = fresh();
    const small = await g.render.plan('veranza', { ...THREE, cameras: ['C07'] });
    const large = await g.render.plan('veranza', { ...THREE, cameras: ['C07'], resolution: '6000 × 3375' });
    expect(large.memoryNeedGb).toBeGreaterThan(small.memoryNeedGb);
    expect((await rejection(g.render.plan('veranza', { ...THREE, cameras: ['C99'] }))).code).toBe('invalid-input');
    expect((await rejection(g.render.plan('cedar', { ...THREE }))).code).toBe('invalid-state');
  });

  it('RN2 submit before any pre-render check rejects pre-render-check-needed and the jobs are unchanged', async () => {
    const g = fresh();
    const before = await g.render.jobs('veranza');
    const error = await rejection(g.render.submit('veranza', THREE));
    expect(error.code).toBe('pre-render-check-needed');
    expect(await g.render.jobs('veranza')).toEqual(before);
  });

  it('RN2 a pre-render check that does not pass still rejects', async () => {
    const g = fresh();
    await g.scene.runCheck('veranza', 'pre-render');
    const before = await g.render.jobs('veranza');
    expect((await rejection(g.render.submit('veranza', THREE))).code).toBe('pre-render-check-needed');
    expect(await g.render.jobs('veranza')).toEqual(before);
    const plan = await g.render.plan('veranza', THREE);
    expect(plan.preRender.passes).toBe(false);
    expect(plan.preRender.openProblems).toBe(1);
    expect(plan.preRender.ranAt).not.toBeNull();
  });

  it('RN3 after the check passes (problem fixed), three cameras give three queued jobs in three new folders', async () => {
    const g = fresh();
    await passPreRender(g, 'fix');
    const existing = await g.render.jobs('veranza');
    const existingFolders = await Promise.all(existing.map(async (j) => (await g.render.job(j.id)).folder));
    const historyBefore = (await g.history.list('veranza')).length;
    const plan = await g.render.plan('veranza', THREE);
    expect(plan.preRender.passes).toBe(true);

    const jobs = await g.render.submit('veranza', THREE);
    expect(jobs).toHaveLength(3);
    expect(jobs.map((j) => j.camera)).toEqual(['C01', 'C02', 'C03']);
    for (const job of jobs) expect(job.state).toBe('queued');

    const details = await Promise.all(jobs.map((j) => g.render.job(j.id)));
    const folders = details.map((d) => d.folder);
    expect(new Set(folders).size).toBe(3);
    for (const folder of folders) expect(existingFolders).not.toContain(folder);
    expect(folders).toEqual(plan.outputFolders);
    expect(new Set(details.map((d) => d.frozenCopy)).size).toBe(1);
    expect(details[0].frozenCopy).toBe(plan.frozenCopy);

    const after = await g.render.jobs('veranza');
    expect(after).toHaveLength(existing.length + 3);
    const history = await g.history.list('veranza');
    expect(history.length).toBe(historyBefore + 1);
    expect(history.filter((e) => e.kind === 'request').length).toBeGreaterThan(0);
  });

  it('RN3 a problem ignored with a note also lets the render go, and a second submit uses new folders again', async () => {
    const g = fresh();
    await passPreRender(g, 'ignore');
    const first = await g.render.submit('veranza', THREE);
    const second = await g.render.submit('veranza', THREE);
    const folders = await Promise.all([...first, ...second].map(async (j) => (await g.render.job(j.id)).folder));
    expect(new Set(folders).size).toBe(6);
  });

  it('RN4 submit with no cameras rejects invalid-input', async () => {
    const g = fresh();
    await passPreRender(g, 'ignore');
    const before = await g.render.jobs('veranza');
    const error = await rejection(g.render.submit('veranza', { ...THREE, cameras: [] }));
    expect(error.code).toBe('invalid-input');
    expect(await g.render.jobs('veranza')).toEqual(before);
  });

  it('RN4 no workstation with enough free memory rejects no-machine-with-enough-memory', async () => {
    const g = fresh();
    await passPreRender(g, 'ignore');
    // C07 at 16K needs more memory than any workstation in the Pool has free.
    const input: RenderInput = { cameras: ['C07'], resolution: '15360 × 8640', when: 'now' };
    const plan = await g.render.plan('veranza', input);
    expect(plan.eligible).toEqual([]);
    expect(plan.notEligible).toHaveLength(6);
    const before = await g.render.jobs('veranza');
    expect((await rejection(g.render.submit('veranza', input))).code).toBe('no-machine-with-enough-memory');
    expect(await g.render.jobs('veranza')).toEqual(before);
  });

  it('RN5 adviseSettings on veranza: a waiting Change of kind render-settings from the Rendering Role', async () => {
    const g = fresh();
    const outcome = await g.render.adviseSettings('veranza');
    expect(outcome.status).toBe('awaiting-decision');
    if (outcome.status !== 'awaiting-decision') return;
    const change = await g.changes.get(outcome.changeId);
    expect(change.kind).toBe('render-settings');
    expect(change.role).toBe('rendering');
    expect(change.state).toBe('awaiting-approval');
    expect(change.items.length).toBe(3);
    const chat = await g.conversation.get('veranza');
    expect(chat.messages.some((m) => m.blocks.some((b) => b.type === 'change' && b.changeId === outcome.changeId))).toBe(true);
    // Asking again while that advice waits gives the same Change.
    const again = await g.render.adviseSettings('veranza');
    expect(again).toEqual(outcome);
    // Without an Attached Scene the Guard refuses it.
    const cedar = await g.render.adviseSettings('cedar');
    expect(cedar.status).toBe('refused');
  });

  it('RN6 the seeded failed job has attempt lines with a reason, and openVantage starts the live link', async () => {
    const g = fresh();
    const job = await g.render.job('job-0439');
    expect(job.state).toBe('failed');
    expect(job.attemptLines.length).toBeGreaterThanOrEqual(1);
    expect(job.attemptLines.some((a) => a.reason && a.reason.length > 0)).toBe(true);
    expect(job.attemptLines).toHaveLength(job.attempts);
    expect(job.messages.some((m) => m.includes('Not enough memory'))).toBe(true);
    expect(job.folder).toMatch(/job-0439/);
    expect((await rejection(g.render.job('job-9999'))).code).toBe('not-found');

    const before = await g.render.vantage('veranza');
    expect(before.installed).toBe(true);
    expect(before.liveLink).toBe('not-started');
    const opened = await g.render.openVantage('veranza');
    expect(opened.liveLink).toBe('started');
    expect(opened.note).toBe(
      'Live review only. Whether the live link can be started by script is unproven; the fallback is one click in 3ds Max.',
    );
    expect((await g.render.vantage('veranza')).liveLink).toBe('started');
    expect((await rejection(g.render.openVantage('cedar'))).code).toBe('invalid-state');
  });

  it('RN6 a retried job keeps its earlier attempts and adds one', async () => {
    const g = fresh();
    await g.render.retry('job-0439');
    const job = await g.render.job('job-0439');
    expect(job.attemptLines).toHaveLength(3);
    expect(job.attemptLines[2].outcome).toBe('queued');
    expect(job.attemptLines[1].reason).toMatch(/Out of memory/);
  });

  it('outputs: every camera with its versions newest first; a finished job is linked to its version', async () => {
    const g = fresh();
    const outputs = await g.render.outputs('veranza');
    expect(outputs.map((o) => o.camera)).toEqual(['C01', 'C02', 'C03', 'C04', 'C05', 'C06', 'C07', 'C08', 'C09', 'C10']);
    const c01 = outputs.find((o) => o.camera === 'C01')!;
    expect(c01.versions.length).toBeGreaterThanOrEqual(2);
    expect(c01.versions[0].version).toBeGreaterThan(c01.versions[1].version);
    expect(c01.versions[0].jobId).toBe('job-0436');
    expect(await g.render.outputs('cedar')).toEqual([]);
  });

  it('openVantage and adviseSettings wait while 3ds Max is busy', async () => {
    const g = fresh();
    expect((await rejection(g.render.openVantage('alder'))).code).toBe('max-unavailable');
    const outcome = await g.render.adviseSettings('alder');
    expect(outcome.status).toBe('refused');
  });
});
