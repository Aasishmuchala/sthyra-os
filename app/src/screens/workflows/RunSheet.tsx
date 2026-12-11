// One Workflow run (`?run=`): each step's status, updating as the Guard moves. Where it waits, a link to that Change
// or Quote in the Project's Chat; a stopped step shows the Guard's reason with "Retry this step"; "Stop the run".

import { useState } from 'react';
import { Link } from 'react-router';
import { ArrowRight, RotateCcw, Square } from 'lucide-react';
import type { WorkflowRun } from '../../guard/types';
import { workflowRunStateLabels } from '../../guard/labels';
import { useGuardAction, useGuardQuery } from '../../guard/react';
import { Button, ConfirmDialog, LevelTag, QueryBoundary, RoleTag, Sheet, Tag, When, useUnknownId } from '../../components';
import { WorkflowSkeleton } from './WorkflowSheet';
import { RUN_TONES, STEP_STATUS_TEXT, UNKNOWN_RUN } from './workflowsText';

interface RunSheetProps {
  runId: string;
  onClose: () => void;
  onOpenWorkflow: (workflowId: string) => void;
}

export function RunSheet({ runId, onClose, onOpenWorkflow }: RunSheetProps) {
  const query = useGuardQuery((g) => g.workflows.getRun(runId), [runId], ['workflows', 'changes', 'conversation']);
  const run = query.data && query.data.id === runId ? query.data : undefined;
  const unknown = useUnknownId(runId, query, UNKNOWN_RUN, onClose);
  if (unknown) return null;

  return (
    <Sheet
      open
      onClose={onClose}
      title={run ? `${run.workflowName} on ${run.projectName}` : 'Workflow run'}
      label="Workflow run"
      side="right"
      width={600}
      dataSheet="workflow-run"
    >
      <QueryBoundary query={{ ...query, data: run }} label="Loading the run" skeleton={<WorkflowSkeleton />}>
        {(r) => <RunBody run={r} onOpenWorkflow={onOpenWorkflow} />}
      </QueryBoundary>
    </Sheet>
  );
}

function RunBody({ run, onOpenWorkflow }: { run: WorkflowRun; onOpenWorkflow: (workflowId: string) => void }) {
  // The step sentences live on the Workflow; a removed Workflow leaves the run readable by number.
  const workflow = useGuardQuery((g) => g.workflows.get(run.workflowId), [run.workflowId], ['workflows']);
  const retry = useGuardAction((g) => g.workflows.retryStep(run.id));
  const stop = useGuardAction((g) => g.workflows.stopRun(run.id));
  const [confirmStop, setConfirmStop] = useState(false);
  const live = run.state === 'running' || run.state === 'waiting-approval' || run.state === 'waiting-quote';
  const stopped = run.state === 'stopped' || run.state === 'failed';
  const chat = `/projects/${encodeURIComponent(run.projectId)}/chat`;

  return (
    <div className="wf-sheet">
      <div className="wf-run__head">
        <Tag tone={RUN_TONES[run.state]}>{workflowRunStateLabels[run.state]}</Tag>
        <span className="wf-sheet__muted">
          Started <When iso={run.startedAt} /> · step {run.atStep} of {run.steps.length}
        </span>
        <span className="wf-sheet__spacer" />
        {workflow.data && (
          <Button variant="ghost" size="sm" onClick={() => onOpenWorkflow(run.workflowId)}>
            Open the Workflow
          </Button>
        )}
      </div>

      <ol className="wf-run" aria-label="Steps of this run">
        {run.steps.map((entry) => {
          const step = workflow.data?.steps.find((s) => s.n === entry.n);
          const current = entry.n === run.atStep;
          return (
            <li
              key={entry.n}
              className={`wf-run__step wf-run__step--${entry.status}${current ? ' is-current' : ''}`}
              data-step={entry.n}
              data-status={entry.status}
              aria-current={current ? 'step' : undefined}
            >
              <span className="wf-steps__n num">{entry.n}</span>
              <div className="wf-run__body">
                <div className="wf-run__line">
                  <span className="wf-run__text">{step?.text ?? `Step ${entry.n}`}</span>
                  <span className={`wf-run__status wf-run__status--${entry.status}`}>{STEP_STATUS_TEXT[entry.status]}</span>
                </div>
                {step && (
                  <span className="wf-steps__meta">
                    <RoleTag role={step.role} />
                    <LevelTag level={step.level} />
                  </span>
                )}
                {entry.note && <p className={`wf-run__note${entry.status === 'stopped' || entry.status === 'reversed' ? ' wf-run__note--stopped' : ''}`}>{entry.note}</p>}
                <StepLinks run={run} entry={entry} chat={chat} />
                {current && stopped && entry.status === 'stopped' && (
                  <div>
                    <Button variant="secondary" size="sm" icon={RotateCcw} pending={retry.pending} onClick={() => void retry.run()}>
                      Retry this step
                    </Button>
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      {retry.error && (
        <p className="tone-danger wf-sheet__error" role="alert">
          {retry.error.message}
        </p>
      )}

      {run.state === 'done' && (
        <p className="wf-sheet__muted">Done. A run does not wait for Keep or Reverse: decide those in the Project's Chat.</p>
      )}

      {live && (
        <div className="wf-sheet__actions">
          <Button variant="secondary" size="sm" icon={Square} onClick={() => setConfirmStop(true)}>
            Stop the run
          </Button>
          <span className="wf-sheet__muted">Every step passes the Guard. Nothing is approved by the run itself.</span>
        </div>
      )}

      <ConfirmDialog
        open={confirmStop}
        title="Stop this run?"
        confirmLabel="Stop the run"
        tone="danger"
        pending={stop.pending}
        onCancel={() => {
          setConfirmStop(false);
          stop.clearError();
        }}
        onConfirm={async () => {
          const done = await stop.run();
          if (done) setConfirmStop(false);
        }}
        body={
          <>
            <p>No further step is sent. A Change or Quote already waiting is left as it is; decide it in Chat.</p>
            {stop.error && (
              <p className="tone-danger" role="alert">
                {stop.error.message}
              </p>
            )}
          </>
        }
      />
    </div>
  );
}

function StepLinks({ run, entry, chat }: { run: WorkflowRun; entry: WorkflowRun['steps'][number]; chat: string }) {
  if (entry.changeId) {
    return (
      <Link className="text-link wf-run__link" to={`${chat}?change=${encodeURIComponent(entry.changeId)}`}>
        {entry.status === 'waiting' ? `Decide ${entry.changeId} in Chat` : `Open ${entry.changeId} in Chat`}
        <ArrowRight size={13} strokeWidth={2} aria-hidden />
      </Link>
    );
  }
  if (entry.quoteId && entry.status === 'waiting') {
    return (
      <Link className="text-link wf-run__link" to={`${chat}?quote=${encodeURIComponent(entry.quoteId)}`}>
        {`Accept or decline Quote ${entry.quoteId} in ${run.projectName}'s Chat`}
        <ArrowRight size={13} strokeWidth={2} aria-hidden />
      </Link>
    );
  }
  return null;
}

