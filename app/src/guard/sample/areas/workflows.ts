// Workflows (T12), member `workflows`. A Workflow is a saved list of Typed Actions and Extension Commands.
// A run is not a pre-approved list: each step is sent through `k.submit`, in order, as this Seat's person, so the
// Locked Set, NDA, cap, Extension and Max rules apply unchanged. A paid step waits for its Quote, a Change step waits
// until the Change is applied (it does not wait for Keep or Reverse), a refusal stops the run with its reason, and a
// step covered by a Standing Approval goes on. A run never approves anything by itself.

import type { WorkflowsMethods } from '../../client';
import type {
  ActionRequest,
  Change,
  Quote,
  RequestOutcome,
  Workflow,
  WorkflowDraft,
  WorkflowRun,
  WorkflowStep,
} from '../../types';
import { GuardError } from '../../types';
import { classify } from '../rules';
import type { Kernel } from '../kernel';
import { makeClock } from '../data/clock';
import {
  MAIN_LIGHTS,
  REFERENCE_SUMMARY,
  STEP_REQUESTS,
  referenceToMaterialSteps,
  seedRuns,
  seedWorkflows,
  type StepRequest,
} from '../data/workflows';

type StoredWorkflow = Omit<Workflow, 'runs'>;

interface WorkflowsArea {
  workflows: StoredWorkflow[];
  /** Newest first. Kept when their Workflow is removed, so a run's address still opens. */
  runs: WorkflowRun[];
  /** The Task that follows each run. */
  runTask: Record<string, string>;
}

const FREE_SCRIPT_REFUSED =
  'A Workflow holds only Typed Actions and Extension Commands. A Free Script cannot be part of one.';
const NO_STEPS = 'A Workflow needs at least one step.';
const NAME_NEEDED = 'Give the Workflow a name.';

export function createWorkflows(k: Kernel): WorkflowsMethods {
  const area = () =>
    k.area<WorkflowsArea>('workflows', () => {
      const c = makeClock(k.clock());
      return { workflows: seedWorkflows(c).map(({ runs: _runs, ...w }) => w), runs: seedRuns(c), runTask: {} };
    });

  const stored = (id: string): StoredWorkflow => {
    const found = area().workflows.find((w) => w.id === id);
    if (!found) k.fail('not-found', `There is no Workflow ${id}.`);
    return found!;
  };

  const runOf = (runId: string): WorkflowRun => {
    const found = area().runs.find((r) => r.id === runId);
    if (!found) k.fail('not-found', `There is no Workflow run ${runId}.`);
    return found!;
  };

  const view = (w: StoredWorkflow): Workflow => ({ ...w, runs: area().runs.filter((r) => r.workflowId === w.id) });

  /** The request a step is sent as, on the Project's selection, asked by this Seat's person. */
  const requestFor = (step: WorkflowStep, projectId: string): ActionRequest => {
    const spec: StepRequest = STEP_REQUESTS[step.action] ?? { target: step.level === 'change' ? 'selection' : 'none' };
    let objectIds: string[] | undefined;
    if (spec.target === 'selection') {
      const names = k.state.maxStatus[projectId]?.selection.names ?? [];
      objectIds = k.objects(projectId).filter((o) => names.includes(o.name)).map((o) => o.id);
    } else if (spec.target === 'lights') {
      const lights = k.objects(projectId).filter((o) => o.kind === 'light');
      const main = lights.filter((o) => MAIN_LIGHTS.test(o.name));
      objectIds = (main.length > 0 ? main : lights.slice(0, 8)).map((o) => o.id);
    }
    return {
      projectId,
      role: step.role,
      requestKind: step.requestKind,
      action: step.action,
      objectIds,
      values: spec.values,
      paid: spec.paid,
      sendsPicture: spec.sendsPicture,
      requestedBy: k.person(),
    };
  };

  const followTask = (run: WorkflowRun) => {
    const taskId = area().runTask[run.id];
    if (!taskId) return;
    const total = run.steps.length;
    const doneCount = run.steps.filter((s) => s.status === 'done').length;
    const note = run.steps[run.atStep - 1]?.note;
    switch (run.state) {
      case 'done':
        k.task.update(taskId, { state: 'done', progress: 1, finishedAt: k.now(), detail: 'Done' });
        break;
      case 'stopped':
      case 'failed':
        k.task.update(taskId, { state: 'failed', progress: null, finishedAt: k.now(), detail: `Stopped at step ${run.atStep}`, error: note });
        break;
      default:
        k.task.update(taskId, { state: 'waiting', progress: doneCount / total, detail: note ?? `Step ${run.atStep} of ${total}` });
    }
  };

  const changed = (run: WorkflowRun) => {
    followTask(run);
    k.store.emit(['workflows', 'conversation'], run.projectId);
  };

  /**
   * Sends steps from `run.atStep` on until one has to wait or stop, or the last is done.
   * Called inside `k.reply`, after a Quote is accepted or declined, and after a Change is applied or rejected.
   */
  const advance = (run: WorkflowRun) => {
    const workflow = area().workflows.find((w) => w.id === run.workflowId);
    while (run.atStep <= run.steps.length) {
      const entry = run.steps[run.atStep - 1];
      const step = workflow?.steps.find((s) => s.n === entry.n);
      if (!step) {
        entry.status = 'stopped';
        entry.note = 'This step is no longer in the Workflow.';
        run.state = 'stopped';
        break;
      }
      run.state = 'running';
      entry.status = 'running';
      let outcome: RequestOutcome;
      try {
        outcome = k.submit(requestFor(step, run.projectId));
      } catch (error) {
        // A step the Guard cannot take stops the run, with the Guard's own reason; it is never left running.
        if (!(error instanceof GuardError)) throw error;
        entry.status = 'stopped';
        entry.note = error.message;
        run.state = 'stopped';
        k.say(run.projectId, { kind: 'guard' }, [{ type: 'notice', tone: 'warning', text: error.message }]);
        break;
      }
      if (outcome.status === 'done') {
        entry.status = 'done';
        entry.note = undefined;
      } else if (outcome.status === 'applied-under-standing-approval') {
        entry.status = 'done';
        entry.changeId = outcome.changeId;
        entry.note = 'Applied under your Standing Approval.';
        k.say(run.projectId, { kind: 'role', role: step.role }, [{ type: 'change', changeId: outcome.changeId }]);
      } else if (outcome.status === 'quoted') {
        entry.status = 'waiting';
        entry.quoteId = outcome.quoteId;
        entry.note = `Waiting for you to accept Quote ${outcome.quoteId}.`;
        run.state = 'waiting-quote';
        k.say(run.projectId, { kind: 'role', role: step.role }, [{ type: 'quote', quoteId: outcome.quoteId }]);
        break;
      } else if (outcome.status === 'awaiting-decision') {
        entry.status = 'waiting';
        entry.changeId = outcome.changeId;
        entry.note = `Waiting for your decision on ${outcome.changeId}.`;
        run.state = 'waiting-approval';
        k.say(run.projectId, { kind: 'role', role: step.role }, [{ type: 'change', changeId: outcome.changeId }]);
        break;
      } else {
        entry.status = 'stopped';
        entry.note = outcome.refusal.reason;
        run.state = 'stopped';
        k.say(run.projectId, { kind: 'guard' }, [{ type: 'refusal', refusal: outcome.refusal }]);
        break;
      }
      if (run.atStep === run.steps.length) {
        run.state = 'done';
        break;
      }
      run.atStep += 1;
    }
    if (run.state === 'done') k.touch(run.projectId, `Workflow "${run.workflowName}" finished`);
    else if (run.state === 'stopped') k.touch(run.projectId, `Workflow "${run.workflowName}" stopped at step ${run.atStep}`);
    changed(run);
  };

  /** The run waiting on this Quote or Change at its current step, if any. */
  const waitingOn = (key: 'quoteId' | 'changeId', id: string, state: WorkflowRun['state']) =>
    area().runs.filter((r) => r.state === state && r.steps[r.atStep - 1]?.[key] === id);

  k.onQuote((quote: Quote) => {
    if (quote.state === 'awaiting') return;
    for (const run of waitingOn('quoteId', quote.id, 'waiting-quote')) {
      const entry = run.steps[run.atStep - 1];
      if (quote.state === 'ran') {
        entry.status = 'done';
        entry.note = undefined;
        if (run.atStep === run.steps.length) {
          run.state = 'done';
          k.touch(run.projectId, `Workflow "${run.workflowName}" finished`);
          changed(run);
        } else {
          run.atStep += 1;
          advance(run);
        }
      } else {
        entry.status = 'stopped';
        entry.note = `Quote ${quote.id} was declined. Nothing was spent.`;
        run.state = 'stopped';
        changed(run);
      }
    }
  });

  k.onChange((change: Change) => {
    if (change.state === 'awaiting-approval' || change.state === 'applying') return;
    for (const run of waitingOn('changeId', change.id, 'waiting-approval')) {
      const entry = run.steps[run.atStep - 1];
      if (change.state === 'awaiting-verdict' || change.state === 'kept') {
        // Applied. The run does not wait for Keep or Reverse.
        entry.status = 'done';
        entry.note = undefined;
        if (run.atStep === run.steps.length) {
          run.state = 'done';
          k.touch(run.projectId, `Workflow "${run.workflowName}" finished`);
          changed(run);
        } else {
          run.atStep += 1;
          advance(run);
        }
      } else if (change.state === 'rejected') {
        entry.status = 'stopped';
        entry.note = `${change.id} was rejected. Nothing changed in the scene.`;
        run.state = 'stopped';
        changed(run);
      } else {
        entry.status = 'reversed';
        entry.note = `The Guard undid ${change.id} after its check.`;
        run.state = 'stopped';
        changed(run);
      }
    }
  });

  /** Checks a draft against the Guard's own tables. Levels and paid steps come from the tables, never the draft. */
  const checkedSteps = (draft: Pick<WorkflowDraft, 'steps'>, projectId: string): WorkflowStep[] => {
    if (!Array.isArray(draft.steps) || draft.steps.length === 0) k.fail('invalid-input', NO_STEPS);
    return draft.steps.map((s, i) => {
      if (s.requestKind === 'free-script' || s.action === 'free-script.propose') k.fail('invalid-input', FREE_SCRIPT_REFUSED);
      if (!s.text || !s.text.trim()) k.fail('invalid-input', `Step ${i + 1} needs a sentence.`);
      const classified = classify({ projectId, role: s.role, requestKind: s.requestKind, action: s.action }, k.state.extensions);
      if (!classified.ok && classified.code !== 'extension-off') k.fail('invalid-input', classified.reason);
      const extension = s.requestKind === 'extension-command' ? k.state.extensions.find((e) => s.action.startsWith(`${e.id}.`)) : undefined;
      const command = extension?.commands.find((c) => `${extension.id}.${c.id}` === s.action);
      const level = classified.ok ? classified.classification.level : (command?.level ?? s.level);
      const paid = classified.ok ? classified.classification.paid : (command?.paid ?? false);
      return {
        n: i + 1,
        text: s.text.trim(),
        requestKind: s.requestKind as WorkflowStep['requestKind'],
        action: s.action,
        role: s.role,
        level,
        paid,
        // Every Change step stops for approval, whatever the draft says.
        approvalPoint: level === 'change',
      };
    });
  };

  const addWorkflow = (input: { name: string; summary: string; writtenFrom: string; steps: WorkflowStep[] }): StoredWorkflow => {
    const workflow: StoredWorkflow = {
      id: k.store.nextId('other', 'wf'),
      name: input.name,
      summary: input.summary,
      writtenFrom: input.writtenFrom,
      createdBy: k.person().name,
      createdAt: k.now(),
      steps: input.steps,
    };
    area().workflows.unshift(workflow);
    k.store.emit(['workflows']);
    return workflow;
  };

  /** What a plan step is as a Workflow step: its Change's action, or the action its words and level point to. */
  const planAction = (step: { text: string; level: string; requestKind: string; paid: boolean; changeId?: string }): string => {
    const change = step.changeId ? k.state.changes.find((c) => c.id === step.changeId) : undefined;
    if (change) return change.action;
    const text = step.text.toLowerCase();
    if (step.requestKind === 'extension-command') {
      const extension = k.state.extensions.find((e) => text.includes(e.name.toLowerCase()));
      const command = extension?.commands.find((c) => c.level === step.level && c.paid === step.paid) ?? extension?.commands.find((c) => c.level === step.level);
      if (extension && command) return `${extension.id}.${command.id}`;
    }
    if (step.level === 'look') return text.includes('selection') ? 'selection.read' : 'scene.summary';
    if (step.level === 'add') return step.paid ? 'picture.generate' : 'object.create';
    return text.includes('material') ? 'material.assign' : 'object.transform';
  };

  return {
    list: () => k.reply(() => area().workflows.map(view)),

    get: (id) => k.reply(() => view(stored(id))),

    draft: (sentence) =>
      k.reply((): WorkflowDraft => {
        const text = typeof sentence === 'string' ? sentence.trim() : '';
        if (!text) k.fail('invalid-input', 'Write one sentence first.');
        const name = text.replace(/[.!?]+$/, '');
        return {
          name: name.length > 48 ? `${name.slice(0, 47).trimEnd()}…` : name,
          summary: REFERENCE_SUMMARY,
          writtenFrom: text,
          steps: referenceToMaterialSteps(),
        };
      }),

    save: (draft) =>
      k.reply(() => {
        const name = typeof draft.name === 'string' ? draft.name.trim() : '';
        const steps = checkedSteps(draft, k.state.projects[0]?.id ?? '');
        if (!name) k.fail('invalid-input', NAME_NEEDED);
        return view(addWorkflow({ name, summary: draft.summary?.trim() || REFERENCE_SUMMARY, writtenFrom: draft.writtenFrom ?? '', steps }));
      }),

    rename: (id, name) =>
      k.reply(() => {
        const workflow = stored(id);
        const value = typeof name === 'string' ? name.trim() : '';
        if (!value) k.fail('invalid-input', NAME_NEEDED);
        workflow.name = value;
        k.store.emit(['workflows']);
        return view(workflow);
      }),

    remove: (id) =>
      k.reply(() => {
        stored(id);
        area().workflows = area().workflows.filter((w) => w.id !== id);
        k.store.emit(['workflows']);
      }),

    run: (id, projectId) =>
      k.reply(() => {
        const workflow = stored(id);
        const project = k.project(projectId);
        const run: WorkflowRun = {
          id: k.store.nextId('other', 'wfrun'),
          workflowId: workflow.id,
          workflowName: workflow.name,
          projectId: project.id,
          projectName: project.name,
          startedAt: k.now(),
          state: 'running',
          atStep: 1,
          steps: workflow.steps.map((s) => ({ n: s.n, status: 'pending' as const })),
        };
        area().runs.unshift(run);
        const task = k.task.add({
          projectId: project.id,
          title: `Workflow: ${workflow.name}`,
          role: 'coordinator',
          state: 'running',
          progress: 0,
          detail: `Step 1 of ${run.steps.length}`,
          link: { kind: 'workflow-run', id: run.id },
        });
        area().runTask[run.id] = task.id;
        k.say(project.id, { kind: 'guard' }, [
          {
            type: 'text',
            text: `${k.person().name} started the Workflow "${workflow.name}". Every step passes the Guard, and every Change step stops for your approval.`,
          },
          { type: 'workflow-run', runId: run.id },
        ]);
        advance(run);
        return run;
      }),

    getRun: (runId) => k.reply(() => runOf(runId)),

    retryStep: (runId) =>
      k.reply(() => {
        const run = runOf(runId);
        if (run.state !== 'stopped' && run.state !== 'failed') k.fail('invalid-state', 'Only a stopped step can be tried again.');
        const entry = run.steps[run.atStep - 1];
        entry.status = 'pending';
        entry.note = undefined;
        delete entry.changeId;
        delete entry.quoteId;
        advance(run);
        return run;
      }),

    stopRun: (runId) =>
      k.reply(() => {
        const run = runOf(runId);
        if (run.state === 'done' || run.state === 'stopped' || run.state === 'failed') {
          k.fail('invalid-state', 'This run has already finished.');
        }
        const entry = run.steps[run.atStep - 1];
        entry.status = 'stopped';
        entry.note = `Stopped by ${k.person().name}. Anything waiting for a decision is left as it is.`;
        run.state = 'stopped';
        k.touch(run.projectId, `Workflow "${run.workflowName}" stopped at step ${run.atStep}`);
        changed(run);
        return run;
      }),

    saveFromPlan: (planId, name) =>
      k.reply(() => {
        const plan = k.state.plans.find((p) => p.id === planId);
        if (!plan) k.fail('not-found', `There is no plan ${planId}.`);
        const value = typeof name === 'string' ? name.trim() : '';
        if (!value) k.fail('invalid-input', NAME_NEEDED);
        const kept = plan!.steps.filter((s) => s.requestKind !== 'free-script');
        const left = plan!.steps.length - kept.length;
        const steps = checkedSteps(
          {
            steps: kept.map((s) => ({
              n: s.n,
              text: s.text,
              requestKind: s.requestKind,
              action: planAction(s),
              role: s.role,
              level: s.level,
              paid: s.paid,
              approvalPoint: s.level === 'change',
            })),
          },
          plan!.projectId,
        );
        const summary =
          left > 0
            ? `${plan!.summary} ${left === 1 ? 'One Free Script step was' : `${left} Free Script steps were`} left out: a Workflow holds only Typed Actions and Extension Commands.`
            : plan!.summary;
        return view(addWorkflow({ name: value, summary, writtenFrom: plan!.summary, steps }));
      }),
  };
}
