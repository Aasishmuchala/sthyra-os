// Workflows in the conversation: a run's card (its state and steps, and a way to the run), and
// "Save as a Workflow" on a plan. Both read the `workflows` member of the Guard.

import { useState } from 'react';
import { Link } from 'react-router';
import { ArrowRight, Workflow as WorkflowIcon } from 'lucide-react';
import type { PlanStep, WorkflowRun } from '../../../../guard/types';
import { workflowRunStateLabels } from '../../../../guard/labels';
import { useGuardAction, useGuardQuery } from '../../../../guard/react';
import { Button, QueryBoundary, Sheet, Skeleton, Tag, TextField, useToast, type TagProps } from '../../../../components';
import './requests.css';

const RUN_TONES: Record<WorkflowRun['state'], TagProps['tone']> = {
  running: 'neutral',
  'waiting-approval': 'warning',
  'waiting-quote': 'warning',
  done: 'ok',
  stopped: 'neutral',
  failed: 'danger',
};

const STEP_TEXT: Record<PlanStep['status'], string> = {
  done: 'Done',
  running: 'Running',
  waiting: 'Waiting for you',
  pending: 'Not started',
  stopped: 'Stopped',
  reversed: 'Reversed',
};

/** A Workflow run as it appears in Chat. */
export function WorkflowRunCard({ runId }: { runId: string }) {
  const query = useGuardQuery((g) => g.workflows.getRun(runId), [runId], ['workflows', 'conversation']);
  return (
    <div className="chat-card run-card" data-block="workflow-run" data-run-id={runId}>
      <QueryBoundary query={query} label="Loading the Workflow run" skeleton={<Skeleton lines={3} />}>
        {(run) => (
          <>
            <div className="run-card__head">
              <div className="run-card__titles">
                <span className="chat-card__kicker label">Workflow run</span>
                <span className="run-card__name">{run.workflowName}</span>
                <span className="chat-card__scene">
                  {run.projectName} · step {run.atStep} of {run.steps.length}
                </span>
              </div>
              <Tag tone={RUN_TONES[run.state]}>{workflowRunStateLabels[run.state]}</Tag>
            </div>
            <ol className="run-card__steps" aria-label="Steps">
              {run.steps.map((step) => (
                <li key={step.n} className={`run-card__step run-card__step--${step.status}`}>
                  <span className="run-card__n num">{step.n}</span>
                  <span className="run-card__status">{STEP_TEXT[step.status]}</span>
                  {step.note && <span className="run-card__note">{step.note}</span>}
                </li>
              ))}
            </ol>
            <div className="run-card__foot">
              <span className="run-card__hint">Each step still passes the Guard. A Change step stops for your approval.</span>
              <Link className="text-link run-card__open" to={`/workflows?run=${encodeURIComponent(run.id)}`}>
                Open the run
                <ArrowRight size={13} strokeWidth={2} aria-hidden />
              </Link>
            </div>
          </>
        )}
      </QueryBoundary>
    </div>
  );
}

const NAME_REASON = 'Give it a name first.';

/** "Save as a Workflow" on a plan card: asks for a name, then the Guard saves the plan's steps. */
export function SaveAsWorkflow({ planId, suggestedName }: { planId: string; suggestedName: string }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(suggestedName);
  const save = useGuardAction((g, id: string, value: string) => g.workflows.saveFromPlan(id, value));

  const close = () => {
    setOpen(false);
    save.clearError();
  };
  const submit = async () => {
    const value = name.trim();
    if (!value) return;
    const workflow = await save.run(planId, value);
    if (!workflow) return;
    setOpen(false);
    toast.show(`Saved as the Workflow "${workflow.name}".`, 'ok');
  };
  const reason = name.trim() === '' && !save.pending ? NAME_REASON : null;

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        icon={WorkflowIcon}
        onClick={() => {
          setName(suggestedName);
          setOpen(true);
        }}
      >
        Save as a Workflow
      </Button>
      <Sheet
        open={open}
        onClose={close}
        side="center"
        width={480}
        title="Save as a Workflow"
        dataSheet="save-workflow"
        footer={
          <>
            <Button variant="secondary" onClick={close} disabled={save.pending}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void submit()} pending={save.pending} disabledReason={reason}>
              Save
            </Button>
          </>
        }
      >
        <div className="save-workflow">
          <TextField label="Name" value={name} onChange={setName} data-autofocus />
          <p className="save-workflow__note">
            A Workflow holds only Typed Actions and Extension Commands, so a Free Script step is left out. When it runs, every
            step still passes the Guard and every Change step stops for your approval.
          </p>
          {save.error && (
            <p className="tone-danger save-workflow__error" role="alert">
              {save.error.message}
            </p>
          )}
        </div>
      </Sheet>
    </>
  );
}
