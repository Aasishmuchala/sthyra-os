// The Render tab: the render queue for this Project and the Pool of studio workstations.

import { useState } from 'react';
import type { PoolWorkstation, RenderJob } from '../../../guard/types';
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
import './RenderTab.css';

const JOB_STATE: Record<RenderJob['state'], { tone: 'neutral' | 'busy' | 'ok' | 'danger'; label: string }> = {
  queued: { tone: 'neutral', label: 'Queued' },
  rendering: { tone: 'busy', label: 'Rendering' },
  done: { tone: 'ok', label: 'Done' },
  failed: { tone: 'danger', label: 'Failed' },
  cancelled: { tone: 'neutral', label: 'Cancelled' },
};

const POOL_STATE: Record<PoolWorkstation['state'], { tone: 'ok' | 'busy' | 'warning' | 'neutral'; label: string }> = {
  free: { tone: 'ok', label: 'Free' },
  rendering: { tone: 'busy', label: 'Rendering' },
  'taken-back': { tone: 'warning', label: 'Taken back by its artist' },
  offline: { tone: 'neutral', label: 'Offline' },
};

const STATE_ORDER: RenderJob['state'][] = ['rendering', 'queued', 'failed', 'done', 'cancelled'];

export function RenderTab() {
  const project = useProject();
  const jobsQuery = useGuardQuery((g) => g.render.jobs(project.id), [project.id], ['render']);
  const poolQuery = useGuardQuery((g) => g.render.pool(), [], ['render']);
  const retry = useGuardAction((g, jobId: string) => g.render.retry(jobId));
  const cancel = useGuardAction((g, jobId: string) => g.render.cancel(jobId));
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<RenderJob | null>(null);

  const state = jobsQuery.state === 'error' || poolQuery.state === 'error' ? 'error' : jobsQuery.state === 'loading' || poolQuery.state === 'loading' ? 'loading' : 'ready';
  const pool = poolQuery.data ?? [];
  const poolById = new Map(pool.map((w) => [w.id, w]));
  const jobs = [...(jobsQuery.data ?? [])].sort((a, b) => STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state));
  const jobById = new Map((jobsQuery.data ?? []).map((j) => [j.id, j]));

  const columns: DataTableColumn<RenderJob>[] = [
    { key: 'camera', header: 'Camera', render: (job) => job.camera },
    { key: 'scene', header: 'Scene', render: (job) => job.sceneFileName },
    { key: 'resolution', header: 'Resolution', render: (job) => <span className="num">{job.resolution}</span> },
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

  const onRowClick = (job: RenderJob) => {
    if (job.state !== 'failed') return;
    setExpandedKey((key) => (key === job.id ? null : job.id));
  };

  return (
    <Screen id="render" state={state} error={jobsQuery.error ?? poolQuery.error}>
      <div className="render">
        <Notice tone="info">Render manager: not connected. This queue is sample data.</Notice>

        <section className="render__section" aria-label="Jobs">
          <SectionLabel>Jobs</SectionLabel>
          <DataTable
            caption="Render jobs"
            columns={columns}
            rows={jobs}
            rowKey={(job) => job.id}
            onRowClick={onRowClick}
            expandedKey={expandedKey}
            renderExpanded={(job) =>
              job.state === 'failed' ? (
                <div className="render-failure">
                  <p className="tone-danger">{job.failure}</p>
                  <p className="tone-muted">Attempt {job.attempts}</p>
                  <div>
                    <Button variant="secondary" size="sm" pending={retry.pending} onClick={() => void retry.run(job.id)}>
                      Retry
                    </Button>
                  </div>
                </div>
              ) : null
            }
            empty={<EmptyState title="No render jobs for this Project." size="sm" />}
          />
        </section>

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
  );
}
