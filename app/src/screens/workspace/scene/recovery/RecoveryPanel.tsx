// Scene, Recovery Points: saved states of the whole scene, newest first, at most five. Take one; restore one
// through the restore dialog (?restore=), which lists exactly what restoring discards.

import { useCallback } from 'react';
import { Link, useSearchParams } from 'react-router';
import { History as HistoryIcon, Unplug } from 'lucide-react';
import type { Project, RecoveryPoint } from '../../../../guard/types';
import { useGuardAction, useGuardQuery } from '../../../../guard/react';
import { recoveryPointMethodLabels, recoveryPointReasonLabels } from '../../../../guard/labels';
import { formatBytes, formatDateTime, plural } from '../../../../lib/format';
import { Button, DataTable, EmptyState, Notice, QueryBoundary, Skeleton, When, useToast, type DataTableColumn, useMaxFree } from '../../../../components';
import { RestoreDialog } from './RestoreDialog';
import './sceneViews.css';

export const KEPT_LINE = 'The last five are kept beside the scene, in _sthyra_recovery.';

export function RecoveryPanel({ project }: { project: Project }) {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const restoreId = params.get('restore');
  const points = useGuardQuery((g) => g.recovery.list(project.id), [project.id], ['recovery']);
  const { blocked } = useMaxFree(project);
  const take = useGuardAction((g) => g.recovery.take(project.id));

  const setRestore = useCallback(
    (id: string | null) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (id === null) next.delete('restore');
          else next.set('restore', id);
          return next;
        },
        { replace: id === null },
      ),
    [setParams],
  );
  const close = useCallback(() => setRestore(null), [setRestore]);

  const columns: DataTableColumn<RecoveryPoint>[] = [
    {
      key: 'when',
      header: 'Taken',
      render: (p) => (
        <div className="scene-views__stack">
          <When iso={p.takenAt} />
          <span className="scene-views__sub">
            {formatDateTime(p.takenAt)} · {p.takenBy}
          </span>
        </div>
      ),
    },
    { key: 'why', header: 'Why', render: (p) => recoveryPointReasonLabels[p.reason] },
    {
      key: 'file',
      header: 'File',
      render: (p) => (
        <span className="scene-views__file" title={`${p.folder}\\${p.fileName}`}>
          {p.fileName}
        </span>
      ),
    },
    { key: 'size', header: 'Size', align: 'right', render: (p) => <span className="num">{formatBytes(p.sizeBytes)}</span> },
    { key: 'how', header: 'How it was taken', render: (p) => <span className="tone-muted">{recoveryPointMethodLabels[p.method]}</span> },
    {
      key: 'change',
      header: 'Change',
      render: (p) =>
        p.changeId ? (
          <Link className="text-link num" to={`/projects/${project.id}/chat?change=${p.changeId}`}>
            {p.changeId}
          </Link>
        ) : (
          <span className="tone-muted">None</span>
        ),
    },
    {
      key: 'restore',
      header: <span className="sr-only">Restore</span>,
      align: 'right',
      render: (p) => (
        <Button size="sm" variant="secondary" aria-label={`Restore ${p.fileName}`} onClick={() => setRestore(p.id)}>
          Restore
        </Button>
      ),
    },
  ];

  return (
    <div className="scene-views" data-view="recovery">
      <div className="scene-views__lead">
        <div className="scene-views__intro">
          <p className="scene-views__line">{KEPT_LINE}</p>
          <p className="scene-views__note">Restoring one is a Change you confirm. A Recovery Point of the scene as it is now is taken first.</p>
        </div>
        <Button
          variant="primary"
          icon={HistoryIcon}
          pending={take.pending}
          disabled={blocked === undefined}
          disabledReason={blocked ?? null}
          onClick={async () => {
            const point = await take.run();
            if (point) toast.show(`Recovery Point taken: ${point.fileName}.`, 'ok');
          }}
        >
          Take a Recovery Point
        </Button>
      </div>
      {take.error && <Notice tone="danger">{take.error.message}</Notice>}

      <QueryBoundary query={points} label="Loading Recovery Points" skeleton={<Skeleton lines={5} />}>
        {(list) =>
          list.length === 0 ? (
            project.attachedScene ? (
              <EmptyState
                icon={HistoryIcon}
                title="No Recovery Points yet"
                text="One is taken at the start of every session, before every Free Script, and whenever you take one."
              />
            ) : (
              <EmptyState
                icon={Unplug}
                title="No Attached Scene yet"
                text="A Recovery Point is taken when a scene is attached and its session starts."
                action={
                  <Link className="text-link" to={`/projects/${project.id}/chat?max=attach`}>
                    Attach an open scene
                  </Link>
                }
              />
            )
          ) : (
            <>
              <DataTable
                caption={`Recovery Points of ${project.name}, newest first`}
                columns={columns}
                rows={list}
                rowKey={(p) => p.id}
                selectedKey={restoreId}
                density="compact"
              />
              <p className="scene-views__count num">{plural(list.length, 'Recovery Point')} of five kept</p>
            </>
          )
        }
      </QueryBoundary>

      <RestoreDialog
        project={project}
        pointId={restoreId}
        blocked={blocked}
        onClose={close}
        onRestored={(outcome) => {
          const n = outcome.reversedChangeIds.length;
          toast.show(
            `Restored ${outcome.point.fileName}. ${n === 0 ? 'No Change by Sthyra OS was discarded' : `${plural(n, 'Change')} ${n === 1 ? 'is' : 'are'} no longer in the scene`}.`,
            'ok',
          );
          close();
        }}
      />
    </div>
  );
}
