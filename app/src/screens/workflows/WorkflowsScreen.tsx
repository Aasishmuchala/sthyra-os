// Workflows: saved lists of Typed Actions and Extension Commands, with their approval points and runs.
// A Workflow, "Write a Workflow" and a run open in sheets addressed by `?workflow=`, `?new=1` and `?run=`;
// the sheets sit beside the screen, so each has its own loading and error states.

import { Plus, Workflow as WorkflowIcon } from 'lucide-react';
import type { Workflow, WorkflowRun } from '../../guard/types';
import { workflowRunStateLabels } from '../../guard/labels';
import { useGuardQuery } from '../../guard/react';
import { Button, DataTable, EmptyState, Screen, SectionLabel, Tag, When, type DataTableColumn, useSheetParams } from '../../components';
import { RunSheet } from './RunSheet';
import { WorkflowSheet } from './WorkflowSheet';
import { WriteWorkflowSheet } from './WriteWorkflowSheet';
import { RUN_TONES, SCREEN_SENTENCE } from './workflowsText';
import './WorkflowsScreen.css';

function latest(runs: WorkflowRun[]): WorkflowRun | null {
  return [...runs].sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0] ?? null;
}

const workflowColumns: DataTableColumn<Workflow>[] = [
  {
    key: 'name',
    header: 'Workflow',
    render: (w) => (
      <div className="wf-name">
        <span className="wf-name__title">{w.name}</span>
        <span className="wf-name__summary">{w.summary}</span>
      </div>
    ),
  },
  { key: 'steps', header: 'Steps', align: 'right', width: 72, render: (w) => <span className="num">{w.steps.length}</span> },
  {
    key: 'stops',
    header: 'Stops for approval',
    width: 150,
    render: (w) => {
      const stops = w.steps.filter((s) => s.approvalPoint).map((s) => s.n);
      if (stops.length === 0) return <span className="tone-muted">Never</span>;
      return <span className="num">{stops.length === 1 ? `Step ${stops[0]}` : `Steps ${stops.join(', ')}`}</span>;
    },
  },
  {
    key: 'last',
    header: 'Last run',
    width: 280,
    render: (w) => {
      const run = latest(w.runs);
      if (!run) return <span className="tone-muted">Not run yet</span>;
      return (
        <span className="wf-last">
          <Tag tone={RUN_TONES[run.state]}>{workflowRunStateLabels[run.state]}</Tag>
          <span className="wf-last__where">
            {run.projectName}, <When iso={run.startedAt} />
          </span>
        </span>
      );
    },
  },
];

const runColumns: DataTableColumn<WorkflowRun>[] = [
  { key: 'workflow', header: 'Workflow', render: (r) => r.workflowName },
  { key: 'project', header: 'Project', render: (r) => r.projectName },
  { key: 'started', header: 'Started', width: 120, render: (r) => <When iso={r.startedAt} /> },
  {
    key: 'at',
    header: 'Where',
    width: 120,
    render: (r) => (
      <span className="num">
        Step {r.atStep} of {r.steps.length}
      </span>
    ),
  },
  { key: 'state', header: 'State', width: 200, render: (r) => <Tag tone={RUN_TONES[r.state]}>{workflowRunStateLabels[r.state]}</Tag> },
];

export function WorkflowsScreen() {
  const list = useGuardQuery((g) => g.workflows.list(), [], ['workflows']);
  const { params, set } = useSheetParams();
  const workflowId = params.get('workflow');
  const runId = params.get('run');
  const writing = params.get('new') === '1';

  const workflows = list.data ?? [];
  const runs = workflows.flatMap((w) => w.runs).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  const write = () => set({ new: '1', workflow: null, run: null });

  return (
    <>
      <Screen
        id="workflows"
        state={list.state === 'error' && !list.data ? 'error' : list.data ? 'ready' : 'loading'}
        error={list.error}
        title="Workflows"
        description={SCREEN_SENTENCE}
        actions={
          <Button variant="primary" icon={Plus} onClick={write}>
            Write a Workflow
          </Button>
        }
      >
        {workflows.length === 0 ? (
          <EmptyState
            icon={WorkflowIcon}
            title="No Workflows yet"
            text="Write one from a sentence, or save a plan in Chat as a Workflow. When it runs, each step still passes the Guard."
            action={
              <Button variant="secondary" icon={Plus} onClick={write}>
                Write a Workflow
              </Button>
            }
          />
        ) : (
          <div className="wf-screen">
            <section className="wf-screen__section" aria-labelledby="wf-list">
              <SectionLabel id="wf-list">Saved</SectionLabel>
              <DataTable
                caption="Workflows"
                columns={workflowColumns}
                rows={workflows}
                rowKey={(w) => w.id}
                selectedKey={workflowId}
                onRowClick={(w) => set({ workflow: w.id, run: null, new: null })}
              />
            </section>
            <section className="wf-screen__section" aria-labelledby="wf-runs">
              <SectionLabel id="wf-runs">Runs</SectionLabel>
              {runs.length === 0 ? (
                <p className="wf-sheet__muted">No runs yet. Open a Workflow and run it on a Project.</p>
              ) : (
                <DataTable
                  caption="Workflow runs"
                  columns={runColumns}
                  rows={runs}
                  rowKey={(r) => r.id}
                  selectedKey={runId}
                  density="compact"
                  onRowClick={(r) => set({ run: r.id, workflow: null, new: null })}
                />
              )}
            </section>
          </div>
        )}
      </Screen>
      {writing && <WriteWorkflowSheet onClose={() => set({ new: null })} onSaved={(id) => set({ new: null, workflow: id })} />}
      {workflowId && (
        <WorkflowSheet workflowId={workflowId} onClose={() => set({ workflow: null })} onOpenRun={(id) => set({ workflow: null, run: id })} />
      )}
      {runId && <RunSheet runId={runId} onClose={() => set({ run: null })} onOpenWorkflow={(id) => set({ run: null, workflow: id })} />}
    </>
  );
}
