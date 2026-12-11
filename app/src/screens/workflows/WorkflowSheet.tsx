// One Workflow (`?workflow=`): its steps, the sentence it was written from, its runs, "Run on a Project",
// rename, and remove with a confirmation.

import { useState } from 'react';
import { Play } from 'lucide-react';
import type { Project, Workflow } from '../../guard/types';
import { workflowRunStateLabels } from '../../guard/labels';
import { useGuardAction, useGuardQuery } from '../../guard/react';
import {
  Button,
  ConfirmDialog,
  QueryBoundary,
  SectionLabel,
  Select,
  Sheet,
  Skeleton,
  Tag,
  TextField,
  When,
  useToast,
  useUnknownId,
} from '../../components';
import { WorkflowSteps } from './WorkflowSteps';
import { EVERY_CHANGE_STOPS, NAME_FIRST, RUN_TONES, UNKNOWN_WORKFLOW } from './workflowsText';

interface WorkflowSheetProps {
  workflowId: string;
  onClose: () => void;
  onOpenRun: (runId: string) => void;
}

export function WorkflowSheet({ workflowId, onClose, onOpenRun }: WorkflowSheetProps) {
  const query = useGuardQuery((g) => g.workflows.get(workflowId), [workflowId], ['workflows']);
  const workflow = query.data && query.data.id === workflowId ? query.data : undefined;
  const unknown = useUnknownId(workflowId, query, UNKNOWN_WORKFLOW, onClose);
  if (unknown) return null;

  return (
    <Sheet open onClose={onClose} title={workflow?.name ?? 'Workflow'} label="Workflow" side="right" width={600} dataSheet="workflow">
      <QueryBoundary query={{ ...query, data: workflow }} label="Loading the Workflow" skeleton={<WorkflowSkeleton />}>
        {(w) => <WorkflowBody workflow={w} onClose={onClose} onOpenRun={onOpenRun} />}
      </QueryBoundary>
    </Sheet>
  );
}

export function WorkflowSkeleton() {
  return (
    <div className="wf-sheet">
      <Skeleton lines={2} />
      <Skeleton height={140} />
      <Skeleton lines={3} />
    </div>
  );
}

function WorkflowBody({ workflow, onClose, onOpenRun }: { workflow: Workflow; onClose: () => void; onOpenRun: (runId: string) => void }) {
  const toast = useToast();
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(workflow.name);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const rename = useGuardAction((g, value: string) => g.workflows.rename(workflow.id, value));
  const remove = useGuardAction((g) => g.workflows.remove(workflow.id).then(() => true));

  const saveName = async () => {
    const saved = await rename.run(name);
    if (saved) setRenaming(false);
  };

  const doRemove = async () => {
    const done = await remove.run();
    if (!done) return;
    setConfirmRemove(false);
    toast.show(`Removed the Workflow "${workflow.name}".`, 'ok');
    onClose();
  };

  return (
    <div className="wf-sheet">
      <div className="wf-sheet__lead">
        <p className="wf-sheet__summary">{workflow.summary}</p>
        {workflow.writtenFrom && (
          <figure className="wf-sentence">
            <figcaption className="label">Written from</figcaption>
            <blockquote className="wf-sentence__text">{workflow.writtenFrom}</blockquote>
          </figure>
        )}
        <p className="wf-sheet__muted">
          Written by {workflow.createdBy}, <When iso={workflow.createdAt} />
        </p>
      </div>

      <section className="wf-sheet__section" aria-label="Steps">
        <SectionLabel as="h3" aside={<span className="wf-sheet__muted">{EVERY_CHANGE_STOPS}</span>}>
          Steps
        </SectionLabel>
        <WorkflowSteps steps={workflow.steps} />
      </section>

      <RunOnProject workflow={workflow} onOpenRun={onOpenRun} />

      <section className="wf-sheet__section" aria-label="Runs">
        <SectionLabel as="h3">Runs</SectionLabel>
        {workflow.runs.length === 0 ? (
          <p className="wf-sheet__muted">Not run yet. Each run is listed here with where it stopped or finished.</p>
        ) : (
          <ul className="wf-runs">
            {workflow.runs.map((run) => (
              <li key={run.id}>
                <button type="button" className="wf-runs__row" onClick={() => onOpenRun(run.id)} aria-label={`Open the run on ${run.projectName}, ${workflowRunStateLabels[run.state]}`}>
                  <When iso={run.startedAt} className="wf-runs__when" />
                  <span className="wf-runs__project">{run.projectName}</span>
                  <span className="wf-runs__at num">
                    Step {run.atStep} of {run.steps.length}
                  </span>
                  <Tag tone={RUN_TONES[run.state]}>{workflowRunStateLabels[run.state]}</Tag>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="wf-sheet__section" aria-label="Name and removal">
        <SectionLabel as="h3">Name</SectionLabel>
        {renaming ? (
          <div className="wf-rename">
            <TextField label="Name" value={name} onChange={setName} error={rename.error?.message} data-autofocus />
            <div className="wf-rename__actions">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setRenaming(false);
                  setName(workflow.name);
                  rename.clearError();
                }}
              >
                Cancel
              </Button>
              <Button variant="primary" size="sm" pending={rename.pending} disabledReason={name.trim() === '' && !rename.pending ? NAME_FIRST : null} onClick={() => void saveName()}>
                Save the name
              </Button>
            </div>
          </div>
        ) : (
          <div className="wf-sheet__actions">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setName(workflow.name);
                setRenaming(true);
              }}
            >
              Rename
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirmRemove(true)}>
              Remove this Workflow
            </Button>
          </div>
        )}
      </section>

      <ConfirmDialog
        open={confirmRemove}
        title={`Remove "${workflow.name}"?`}
        tone="danger"
        confirmLabel="Remove"
        pending={remove.pending}
        onCancel={() => {
          setConfirmRemove(false);
          remove.clearError();
        }}
        onConfirm={() => void doRemove()}
        body={
          <>
            <p>It can no longer be run. Its past runs, and the Changes they made, stay in each Project's History.</p>
            {remove.error && (
              <p className="tone-danger" role="alert">
                {remove.error.message}
              </p>
            )}
          </>
        }
      />
    </div>
  );
}

function RunOnProject({ workflow, onOpenRun }: { workflow: Workflow; onOpenRun: (runId: string) => void }) {
  const projects = useGuardQuery((g) => g.projects.list(), [], ['projects']);
  const [projectId, setProjectId] = useState('');
  const run = useGuardAction((g, id: string) => g.workflows.run(workflow.id, id));

  const options = (projects.data ?? []).map((p: Project) => ({
    value: p.id,
    label: p.archived ? `${p.name} (archived)` : p.name,
    disabled: p.archived,
  }));

  const start = async () => {
    const started = await run.run(projectId);
    if (started) onOpenRun(started.id);
  };

  return (
    <section className="wf-sheet__section" aria-label="Run on a Project">
      <SectionLabel as="h3">Run on a Project</SectionLabel>
      <QueryBoundary query={projects} label="Loading the Projects" skeleton={<Skeleton lines={1} />}>
        {() => (
          <div className="wf-run-on">
            <Select
              label="Project"
              value={projectId}
              onChange={setProjectId}
              options={[{ value: '', label: 'Choose a Project', disabled: true }, ...options]}
            />
            <Button
              variant="primary"
              icon={Play}
              pending={run.pending}
              disabledReason={projectId === '' && !run.pending ? 'Choose a Project first.' : null}
              onClick={() => void start()}
            >
              Run
            </Button>
          </div>
        )}
      </QueryBoundary>
      <p className="wf-sheet__muted">Each step is sent to the Guard as you. A paid step waits for its Quote and a Change step waits for your approval.</p>
      {run.error && (
        <p className="tone-danger wf-sheet__error" role="alert">
          {run.error.message}
        </p>
      )}
    </section>
  );
}
