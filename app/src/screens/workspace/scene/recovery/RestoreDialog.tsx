// The restore dialog (?restore=): which Recovery Point, and exactly what restoring it discards. Restoring is a
// Change at the strictest setting, so the button waits until the person has ticked that they read the list.

import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { Project, RestoreOutcome } from '../../../../guard/types';
import { useGuardAction, useGuardQuery } from '../../../../guard/react';
import { recoveryPointReasonLabels } from '../../../../guard/labels';
import { formatBytes, formatDateTime, plural } from '../../../../lib/format';
import { Button, ChangeStateTag, Checkbox, KeyValue, Notice, QueryBoundary, SectionLabel, Sheet, Skeleton, When, useToast } from '../../../../components';

export const READ_IT = 'I have read what will be discarded';

function droppedLine(n: number): string {
  if (n === 0) return 'No Standing Approvals are dropped.';
  return `${plural(n, 'Standing Approval')} ${n === 1 ? 'is' : 'are'} dropped.`;
}

export function RestoreDialog({
  project,
  pointId,
  blocked,
  onClose,
  onRestored,
}: {
  project: Project;
  pointId: string | null;
  /** Why 3ds Max is not free, null when it is, undefined while that loads. */
  blocked: string | null | undefined;
  onClose: () => void;
  onRestored: (outcome: RestoreOutcome) => void;
}) {
  const toast = useToast();
  const preview = useGuardQuery((g) => (pointId ? g.recovery.preview(pointId) : Promise.resolve(null)), [pointId], ['recovery', 'changes', 'session']);
  const restore = useGuardAction((g, id: string) => g.recovery.restore(id, { confirm: true }));
  const [read, setRead] = useState(false);

  useEffect(() => {
    setRead(false);
    restore.clearError();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pointId]);

  const data = preview.data && preview.data.point.id === pointId ? preview.data : undefined;
  const notHere =
    pointId !== null &&
    ((preview.state === 'error' && preview.error?.code === 'not-found') || (data !== undefined && data.point.projectId !== project.id));

  // An unknown id: say so once and remove the parameter, as the approval sheet does.
  const reported = useRef<string | null>(null);
  useEffect(() => {
    if (pointId === null) reported.current = null;
  }, [pointId]);
  useEffect(() => {
    if (!notHere || reported.current === pointId) return;
    reported.current = pointId;
    toast.show('That Recovery Point is not in this Project.', 'danger');
    onClose();
  }, [notHere, pointId, toast, onClose]);

  const open = pointId !== null && !notHere;
  const reason = blocked ?? (read ? null : 'Tick the box above first.');

  return (
    <Sheet
      open={open}
      onClose={onClose}
      side="center"
      width={580}
      dataSheet="restore"
      label="Recovery Point"
      title={data ? `Restore ${data.point.fileName}?` : 'Restore a Recovery Point?'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} data-autofocus>
            Cancel
          </Button>
          <Button
            variant="danger"
            pending={restore.pending}
            disabled={!data || blocked === undefined}
            disabledReason={data ? reason : null}
            onClick={async () => {
              if (!data) return;
              const outcome = await restore.run(data.point.id);
              if (outcome) onRestored(outcome);
            }}
          >
            Restore this Recovery Point
          </Button>
        </>
      }
    >
      <QueryBoundary query={{ ...preview, data }} label="Loading what restoring discards" skeleton={<Skeleton lines={6} />}>
        {(p) => (
          <div className="restore">
            <KeyValue
              rows={[
                { label: 'File', value: <span className="scene-views__file">{p.point.fileName}</span> },
                {
                  label: 'Taken',
                  value: (
                    <span>
                      <When iso={p.point.takenAt} /> by {p.point.takenBy} · {formatDateTime(p.point.takenAt)}
                    </span>
                  ),
                },
                { label: 'Why', value: recoveryPointReasonLabels[p.point.reason] },
                { label: 'Scene', value: p.point.sceneFileName },
                { label: 'Size', value: <span className="num">{formatBytes(p.point.sizeBytes)}</span> },
              ]}
            />

            <section className="restore__discards" aria-label="What restoring discards">
              <SectionLabel as="h3">What restoring discards</SectionLabel>
              {p.changes.length === 0 ? (
                <p className="restore__none">No Change by Sthyra OS since then.</p>
              ) : (
                <ul className="restore__changes">
                  {p.changes.map((c) => (
                    <li key={c.id} className="restore__change" data-change-id={c.id}>
                      <Link className="text-link num restore__change-id" to={`/projects/${project.id}/chat?change=${c.id}`}>
                        {c.id}
                      </Link>
                      <span className="restore__change-title">{c.title}</span>
                      <ChangeStateTag state={c.state} />
                    </li>
                  ))}
                </ul>
              )}
              <ul className="restore__facts">
                <li>{p.ownWorkNote}</li>
                <li>{droppedLine(p.standingApprovals)}</li>
                <li>A Recovery Point of the scene as it is now is taken first.</li>
              </ul>
            </section>

            <Checkbox label={READ_IT} checked={read} onChange={setRead} />
            {restore.error && <Notice tone="danger">{restore.error.message}</Notice>}
          </div>
        )}
      </QueryBoundary>
    </Sheet>
  );
}
