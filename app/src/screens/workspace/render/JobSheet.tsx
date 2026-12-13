// One render job (?job=): its state, every attempt with the workstation, outcome and reason, V-Ray's messages,
// its own folder and the frozen copy it renders from, and Retry or Cancel.

import { useState } from 'react';
import type { RenderJob, RenderJobDetail } from '../../../guard/types';
import { useGuardAction, useGuardQuery } from '../../../guard/react';
import {
  Button,
  ConfirmDialog,
  DataTable,
  KeyValue,
  Notice,
  Picture,
  ProgressBar,
  QueryBoundary,
  SectionLabel,
  Sheet,
  Skeleton,
  StatusDot,
  When,
  type DataTableColumn,
  useUnknownParam,
} from '../../../components';
import { JOB_STATE } from './renderText';
import './JobSheet.css';
import { archivedReason } from '../../../guard/labels';
import { useProject } from '../../../shell/WorkspaceLayout';

type Attempt = RenderJobDetail['attemptLines'][number];

const attemptColumns: DataTableColumn<Attempt>[] = [
  { key: 'n', header: 'Attempt', width: 72, render: (a) => <span className="num">{a.n}</span> },
  { key: 'workstation', header: 'Workstation', width: 132, render: (a) => a.workstation },
  { key: 'outcome', header: 'Outcome', width: 120, render: (a) => <StatusDot tone={JOB_STATE[a.outcome].tone} label={JOB_STATE[a.outcome].label} /> },
  { key: 'reason', header: 'Reason', render: (a) => (a.reason ? <span className="render-job__reason">{a.reason}</span> : <span className="tone-muted">–</span>) },
];

export function JobSheet({ projectId, jobId, onClose }: { projectId: string; jobId: string; onClose: () => void }) {
  const project = useProject();
  const job = useGuardQuery((g) => g.render.job(jobId), [jobId], ['render']);
  const retry = useGuardAction((g, id: string) => g.render.retry(id));
  const cancel = useGuardAction((g, id: string) => g.render.cancel(id));
  const [cancelling, setCancelling] = useState(false);

  const unknown = (job.data === undefined && job.error?.code === 'not-found') || (job.data !== undefined && job.data.projectId !== projectId);
  useUnknownParam(jobId, unknown, 'That render job is not in this Project.', onClose);
  if (unknown) return null;

  const j = job.data;
  const canRetry = j && (j.state === 'failed' || j.state === 'cancelled');
  const canCancel = j && (j.state === 'queued' || j.state === 'rendering');
  const actionError = retry.error ?? cancel.error;

  const footer = j ? (
    <div className="render-job__footer">
      {canCancel && (
        <Button variant="ghost" onClick={() => setCancelling(true)}>
          Cancel
        </Button>
      )}
      {canRetry && (
        <Button variant="secondary" pending={retry.pending} disabledReason={archivedReason(project)} onClick={() => void retry.run(j.id)}>
          Retry
        </Button>
      )}
      <Button variant={canRetry || canCancel ? 'ghost' : 'primary'} onClick={onClose}>
        Close
      </Button>
    </div>
  ) : null;

  return (
    <>
      <Sheet
        open
        onClose={onClose}
        title={j ? `Camera ${j.camera}` : 'Render job'}
        label={`Render job ${jobId}`}
        side="right"
        width={680}
        dataSheet="render-job"
        footer={footer}
      >
        <QueryBoundary query={job} label="Loading the render job" skeleton={<Skeleton lines={8} />}>
          {(d) => <JobBody job={d} />}
        </QueryBoundary>
        {actionError && (
          <Notice tone="danger" className="render-job__error">
            {actionError.message}
          </Notice>
        )}
      </Sheet>
      <ConfirmDialog
        open={cancelling && Boolean(j)}
        title={j ? `Cancel the render of camera ${j.camera}?` : 'Cancel this render?'}
        body="The job stops and its workstation is released. You can send it again later."
        confirmLabel="Cancel the render"
        cancelLabel="Keep it"
        tone="danger"
        pending={cancel.pending}
        onCancel={() => setCancelling(false)}
        onConfirm={() => {
          if (!j) return;
          void cancel.run(j.id).then(() => setCancelling(false));
        }}
      />
    </>
  );
}

function stateLine(job: RenderJob) {
  const s = JOB_STATE[job.state];
  return <StatusDot tone={s.tone} label={s.label} />;
}

function JobBody({ job }: { job: RenderJobDetail }) {
  return (
    <div className="render-job">
      <div className="render-job__state" data-testid="job-state">
        {stateLine(job)}
        {job.state === 'rendering' && (
          <div className="render-job__progress">
            <ProgressBar value={job.progress} label={`Progress of camera ${job.camera}`} showValue />
            {job.etaMinutes !== null && <span className="tone-muted">about {job.etaMinutes} min left</span>}
          </div>
        )}
      </div>

      {job.state === 'failed' && job.failure && (
        <Notice tone="danger" title="The render failed">
          {job.failure}
        </Notice>
      )}

      {job.state === 'done' && job.output && <Picture media={job.output} ratio="16/9" className="render-job__picture" />}

      <KeyValue
        rows={[
          { label: 'Scene', value: job.sceneFileName },
          { label: 'Resolution', value: <span className="num">{job.resolution}</span> },
          { label: 'Memory need', value: <span className="num">{job.memoryNeedGb} GB</span> },
          {
            label: 'Sent',
            value: (
              <>
                {job.submittedBy}, <When iso={job.submittedAt} />
              </>
            ),
          },
        ]}
      />

      <section className="render-job__section" aria-label="Attempts">
        <SectionLabel>Attempts</SectionLabel>
        <DataTable
          caption="Attempts"
          density="compact"
          columns={attemptColumns}
          rows={job.attemptLines}
          rowKey={(a) => String(a.n)}
          empty={<p className="tone-muted render-job__empty">No attempt yet.</p>}
        />
      </section>

      <section className="render-job__section" aria-label="V-Ray's messages">
        <SectionLabel>V-Ray’s messages</SectionLabel>
        {job.messages.length === 0 ? (
          <p className="tone-muted render-job__empty">V-Ray has not started on this job yet.</p>
        ) : (
          <pre className="render-log" data-testid="vray-messages">
            {job.messages.map((line, i) => (
              <span key={i} className={['render-log__line', /^(\[[^\]]*\]\s*)?error:/.test(line) ? 'is-error' : ''].filter(Boolean).join(' ')}>
                {line}
                {'\n'}
              </span>
            ))}
          </pre>
        )}
      </section>

      <section className="render-job__section" aria-label="Folders">
        <SectionLabel>Folders</SectionLabel>
        <KeyValue
          layout="stacked"
          rows={[
            { label: 'This job’s folder', value: <code className="render-path">{job.folder}</code> },
            { label: 'Frozen copy it renders from', value: <code className="render-path">{job.frozenCopy}</code> },
          ]}
        />
      </section>
    </div>
  );
}
