// Scene, Set Aside: objects a Change set aside instead of deleting them, one group per Change. Bringing them back
// is reversing that Change, with the same "objects changed since" confirmation History uses.

import { useState } from 'react';
import { Link } from 'react-router';
import { Archive, Undo2 } from 'lucide-react';
import { GuardError, type Project, type SetAsideObject } from '../../../../guard/types';
import { useGuard, useGuardQuery } from '../../../../guard/react';
import { formatDateTime, plural } from '../../../../lib/format';
import { Button, ConfirmDialog, DataTable, EmptyState, Notice, QueryBoundary, Skeleton, When, useToast, type DataTableColumn, useMaxFree } from '../../../../components';
import '../recovery/sceneViews.css';

export const SET_ASIDE_LINE = 'Sthyra OS sets objects aside instead of deleting them. They wait on a hidden, frozen Sthyra layer.';

interface Group {
  changeId: string;
  objects: SetAsideObject[];
}

function groupByChange(objects: SetAsideObject[]): Group[] {
  const groups: Group[] = [];
  for (const object of objects) {
    const group = groups.find((g) => g.changeId === object.changeId);
    if (group) group.objects.push(object);
    else groups.push({ changeId: object.changeId, objects: [object] });
  }
  return groups;
}

const columns: DataTableColumn<SetAsideObject>[] = [
  { key: 'name', header: 'Object', render: (o) => <span className="scene-views__file">{o.name}</span> },
  { key: 'layer', header: 'Original layer', render: (o) => <span className="scene-views__file">{o.originalLayer}</span> },
  {
    key: 'when',
    header: 'Set aside',
    render: (o) => (
      <span title={formatDateTime(o.setAsideAt)}>
        <When iso={o.setAsideAt} />
      </span>
    ),
  },
  { key: 'by', header: 'By', render: (o) => o.by },
];

export function SetAsidePanel({ project }: { project: Project }) {
  const guard = useGuard();
  const toast = useToast();
  const objects = useGuardQuery((g) => g.scene.setAside(project.id), [project.id], ['changes', 'scene']);
  const { blocked } = useMaxFree(project);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [differing, setDiffering] = useState<{ group: Group; objectNames: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const bringBack = async (group: Group, confirmDiffering = false) => {
    setPendingId(group.changeId);
    setError(null);
    try {
      await guard.decisions.reverse(group.changeId, confirmDiffering ? { confirmDiffering: true } : undefined);
      setDiffering(null);
      const layers = [...new Set(group.objects.map((o) => o.originalLayer))].join(', ');
      toast.show(`Brought back: ${plural(group.objects.length, 'object')} on ${layers} again.`, 'ok');
    } catch (reason) {
      if (reason instanceof GuardError && reason.code === 'objects-differ') {
        const details = reason.details as { objectNames?: string[] } | undefined;
        setDiffering({ group, objectNames: details?.objectNames ?? [] });
      } else {
        setDiffering(null);
        setError(reason instanceof Error ? reason.message : 'The objects could not be brought back.');
      }
    } finally {
      setPendingId(null);
    }
  };

  return (
    <div className="scene-views" data-view="set-aside">
      <div className="scene-views__lead">
        <div className="scene-views__intro">
          <p className="scene-views__line">{SET_ASIDE_LINE}</p>
          <p className="scene-views__note">Bringing them back reverses the Change that set them aside.</p>
        </div>
      </div>
      {error && <Notice tone="danger">{error}</Notice>}

      <QueryBoundary query={objects} label="Loading Set Aside" skeleton={<Skeleton lines={4} />}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState
              icon={Archive}
              title="Nothing is set aside"
              text={
                project.attachedScene
                  ? 'When a Change you approve sets objects aside, they are listed here and can be brought back.'
                  : 'This Project has no Attached Scene. Objects a Change sets aside are listed here.'
              }
            />
          ) : (
            <div className="set-aside-groups">
              {groupByChange(list).map((group) => (
                <section key={group.changeId} className="set-aside-group" aria-label={`Set aside by ${group.changeId}`} data-change-id={group.changeId}>
                  <div className="set-aside-group__head">
                    <p className="set-aside-group__title">
                      <span className="set-aside-group__name">{plural(group.objects.length, 'object')}</span>
                      <span className="tone-muted">
                        set aside by{' '}
                        <Link className="text-link num" to={`/projects/${project.id}/chat?change=${group.changeId}`}>
                          {group.changeId}
                        </Link>
                      </span>
                    </p>
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={Undo2}
                      pending={pendingId === group.changeId && differing === null}
                      disabled={blocked === undefined || (pendingId !== null && pendingId !== group.changeId)}
                      disabledReason={blocked ?? null}
                      aria-label={`Bring back the objects of ${group.changeId}`}
                      onClick={() => bringBack(group)}
                    >
                      Bring back
                    </Button>
                  </div>
                  <DataTable
                    caption={`Objects set aside by ${group.changeId}`}
                    columns={columns}
                    rows={group.objects}
                    rowKey={(o) => o.objectId}
                    density="compact"
                  />
                </section>
              ))}
            </div>
          )
        }
      </QueryBoundary>

      <ConfirmDialog
        open={differing !== null}
        title="Some objects changed since"
        body={
          differing && (
            <div className="scene-views__differ">
              <p>
                These objects were changed again after {differing.group.changeId} was kept. Bringing them back puts back the values from
                before {differing.group.changeId} on every object, including these:
              </p>
              <ul className="scene-views__differ-names">
                {differing.objectNames.map((name) => (
                  <li key={name}>{name}</li>
                ))}
              </ul>
            </div>
          )
        }
        confirmLabel="Bring back anyway"
        pending={differing !== null && pendingId === differing.group.changeId}
        onConfirm={() => differing && bringBack(differing.group, true)}
        onCancel={() => setDiffering(null)}
      />
    </div>
  );
}
