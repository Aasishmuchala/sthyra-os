// The Render tab: the render queue for this Project, sending cameras to render (?submit=1), one job (?job=),
// outputs by camera (?outputs=), settings advice, Vantage, and the Pool of studio workstations.

import { useState } from 'react';
import { Clapperboard } from 'lucide-react';
import type { RenderJob } from '../../../guard/types';
import { useGuardAction, useGuardQuery } from '../../../guard/react';
import { useProject } from '../../../shell/WorkspaceLayout';
import {
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  EmptyState,
  Meter,
  Notice,
  ProgressBar,
  Screen,
  SectionLabel,
  StatusDot,
  When,
  type DataTableColumn,
} from '../../../components';
import { JOB_STATE, NOT_CONNECTED, POOL_STATE } from './renderText';
import { useRenderParam } from './renderHooks';
import { SubmitSheet } from './SubmitSheet';
import { JobSheet } from './JobSheet';
import { OutputsSection, OutputsSheet } from './Outputs';
import { SettingsAdvice, VantagePanel } from './AdviceAndVantage';
import './RenderTab.css';
import { archivedReason } from '../../../guard/labels';

const STATE_ORDER: RenderJob['state'][] = ['rendering', 'queued', 'failed', 'done', 'cancelled'];

export function RenderTab() {
  const project = useProject();
  const jobsQuery = useGuardQuery((g) => g.render.jobs(project.id), [project.id], ['render']);
  const poolQuery = useGuardQuery((g) => g.render.pool(), [], ['render']);
  const cancel = useGuardAction((g, jobId: string) => g.render.cancel(jobId));
  const [cancelling, setCancelling] = useState<RenderJob | null>(null);
  const [submitParam, setSubmit] = useRenderParam('submit');
  const [jobParam, setJob] = useRenderParam('job');
  const [outputsParam, setOutputs] = useRenderParam('outputs');

  const state = jobsQuery.state === 'error' || poolQuery.state === 'error' ? 'error' : jobsQuery.state === 'loading' || poolQuery.state === 'loading' ? 'loading' : 'ready';
  const pool = poolQuery.data ?? [];
  const poolById = new Map(pool.map((w) => [w.id, w]));
  const jobs = [...(jobsQuery.data ?? [])].sort((a, b) => STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state));
  const jobById = new Map((jobsQuery.data ?? []).map((j) => [j.id, j]));

  const columns: DataTableColumn<RenderJob>[] = [
    { key: 'camera', header: 'Camera', render: (job) => job.camera },
    { key: 'scene', header: 'Scene', render: (job) => job.sceneFileName },
    { key: 'resolution', header: 'Resolution', render: (job) => <span className="num render-nowrap">{job.resolution}</span> },
    {
      key: 'state',
      header: 'State',
      render: (job) => <StatusDot tone={JOB_STATE[job.state].tone} label={JOB_STATE[job.state].label} />,
    },
    {
      key: 'progress',
      header: 'Progress',
      width: 180,
      render: (job) => {
        if (job.state === 'rendering') {
          return (
            <div className="render-progress">
              <ProgressBar value={job.progress} label={`Progress of camera ${job.camera}`} showValue />
              {job.etaMinutes !== null && <span className="render-progress__eta">about {job.etaMinutes} min left</span>}
            </div>
          );
        }
        if (job.state === 'done') return <span className="num">100%</span>;
        return <span className="tone-muted">–</span>;
      },
    },
    {
      key: 'workstation',
      header: 'Workstation',
      render: (job) => {
        const ws = job.workstationId ? poolById.get(job.workstationId) : undefined;
        return ws ? ws.name : <span className="tone-muted">–</span>;
      },
    },
    {
      key: 'submitted',
      header: 'Submitted',
      render: (job) => (
        <span className="render-submitted">
          {job.submittedBy} <When iso={job.submittedAt} className="tone-muted" />
        </span>
      ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      render: (job) =>
        job.state === 'queued' || job.state === 'rendering' ? (
          <Button variant="ghost" size="sm" onClick={() => setCancelling(job)}>
            Cancel
          </Button>
        ) : null,
    },
  ];

  return (
    <>
      <Screen id="render" state={state} error={jobsQuery.error ?? poolQuery.error}>
        <div className="render">
          <Notice tone="info">{NOT_CONNECTED}</Notice>

          <section className="render__section" aria-label="Jobs">
            <SectionLabel
              aside={
                <Button variant="primary" size="sm" icon={Clapperboard} disabledReason={archivedReason(project)} onClick={() => setSubmit('1')}>
                  Render cameras
                </Button>
              }
            >
              Jobs
            </SectionLabel>
            <DataTable
              caption="Render jobs"
              columns={columns}
              rows={jobs}
              rowKey={(job) => job.id}
              onRowClick={(job) => setJob(job.id)}
              selectedKey={jobParam}
              empty={
                <EmptyState
                  title="No render jobs for this Project."
                  text="Jobs appear here once cameras are sent with Render cameras, after the pre-render check passes."
                  size="sm"
                />
              }
            />
          </section>

          <section className="render__section" aria-label="Outputs">
            <SectionLabel>Outputs</SectionLabel>
            <OutputsSection projectId={project.id} onOpen={(camera) => setOutputs(camera)} />
          </section>

          <div className="render__pair">
            <SettingsAdvice project={project} />
            <VantagePanel project={project} />
          </div>

          <section className="render__section" aria-label="Pool">
            <SectionLabel>Pool</SectionLabel>
            <p className="render__sentence">The studio workstations that take render jobs while their artist is away.</p>
            {pool.length === 0 ? (
              <EmptyState title="No workstations in the Pool." size="sm" />
            ) : (
              <div className="render-pool">
                {pool.map((ws) => {
                  const status = POOL_STATE[ws.state];
                  const job = ws.currentJobId ? jobById.get(ws.currentJobId) : undefined;
                  return (
                    <Card key={ws.id} className="render-pool__card" data-testid="pool-card">
                      <div className="render-pool__head">
                        <h3 className="render-pool__name">{ws.name}</h3>
                        <StatusDot tone={status.tone} label={status.label} />
                      </div>
                      <p className="render-pool__artist">{ws.artist}</p>
                      <div className="render-pool__memory">
                        <Meter
                          label="Memory"
                          value={ws.memoryUsedGb ?? 0}
                          max={ws.memoryGb}
                          valueText={ws.memoryUsedGb !== null ? `${ws.memoryUsedGb} of ${ws.memoryGb} GB` : `${ws.memoryGb} GB`}
                        />
                        <span className="render-pool__memory-text num">
                          <span className="label">Memory</span>{' '}
                          {ws.memoryUsedGb !== null ? `${ws.memoryUsedGb} of ${ws.memoryGb} GB` : `${ws.memoryGb} GB`}
                        </span>
                      </div>
                      <p className="render-pool__line">{ws.gpu}</p>
                      {job && <p className="render-pool__line">Camera {job.camera}</p>}
                      {ws.note && <p className="render-pool__note">{ws.note}</p>}
                    </Card>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        <ConfirmDialog
          open={cancelling !== null}
          title={cancelling ? `Cancel the render of camera ${cancelling.camera}?` : 'Cancel this render?'}
          body="The job stops and its workstation is released. You can send it again later."
          confirmLabel="Cancel the render"
          cancelLabel="Keep it"
          tone="danger"
          pending={cancel.pending}
          onCancel={() => setCancelling(null)}
          onConfirm={() => {
            const job = cancelling;
            if (!job) return;
            void cancel.run(job.id).then(() => setCancelling(null));
          }}
        />
      </Screen>
      {/* Outside the screen's own states: each sheet loads and fails on its own, so a deep link always opens it. */}
      {submitParam && <SubmitSheet project={project} onClose={() => setSubmit(null)} />}
      {jobParam && <JobSheet key={jobParam} projectId={project.id} jobId={jobParam} onClose={() => setJob(null)} />}
      {outputsParam && <OutputsSheet key={outputsParam} projectId={project.id} camera={outputsParam} onClose={() => setOutputs(null)} />}
    </>
  );
}
