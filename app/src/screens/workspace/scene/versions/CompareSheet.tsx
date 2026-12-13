// What changed between two versions (?from=&to=): rows grouped by kind, locked objects marked, and a row that a
// Change made linking to that Change.

import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { GitCompare, Lock } from 'lucide-react';
import type { Project, SceneComparison, SceneComparisonKind, SceneVersion } from '../../../../guard/types';
import { useGuardQuery } from '../../../../guard/react';
import { sceneComparisonKindLabels } from '../../../../guard/labels';
import { plural } from '../../../../lib/format';
import { EmptyState, QueryBoundary, Sheet, Skeleton, Tag, useToast } from '../../../../components';

const KIND_ORDER: SceneComparisonKind[] = ['added', 'removed', 'moved', 'reshaped', 'material', 'light', 'set-aside'];

export const NOTHING_DIFFERS = 'Nothing differs between these two versions.';

function Rows({ comparison, project }: { comparison: SceneComparison; project: Project }) {
  if (comparison.rows.length === 0) {
    return <EmptyState icon={GitCompare} size="sm" title={NOTHING_DIFFERS} text="The two files hold the same objects with the same values." />;
  }
  const groups = KIND_ORDER.map((kind) => ({ kind, rows: comparison.rows.filter((r) => r.kind === kind) })).filter((g) => g.rows.length > 0);
  const bySthyra = comparison.rows.filter((r) => r.changeId !== null).length;
  const locked = comparison.rows.filter((r) => r.locked).length;
  return (
    <>
      <p className="compare__summary num" data-testid="compare-summary">
        {plural(comparison.rows.length, 'difference')} · {bySthyra} made by a Change in Sthyra OS · {locked === 0 ? 'no locked object' : plural(locked, 'locked object')}
      </p>
      {groups.map(({ kind, rows }) => (
        <section key={kind} className="compare__group" aria-label={sceneComparisonKindLabels[kind]}>
          <h3 className="compare__group-title">
            {sceneComparisonKindLabels[kind]}
            <span className="compare__group-count num">{rows.length}</span>
          </h3>
          <ul className="compare__rows">
            {rows.map((r, i) => (
              <li key={`${r.objectName}-${i}`} className="compare__row" data-object-name={r.objectName}>
                <span className="compare__object">
                  {r.objectName}
                  {r.locked && (
                    <Tag icon={Lock} tone="warning">
                      Locked
                    </Tag>
                  )}
                </span>
                <span className="compare__detail">{r.detail}</span>
                <span className="compare__by">
                  {r.changeId ? (
                    <Link className="text-link num" to={`/projects/${project.id}/chat?change=${r.changeId}`}>
                      {r.changeId}
                    </Link>
                  ) : (
                    'Not by Sthyra OS'
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

export function CompareSheet({
  project,
  fromId,
  toId,
  versions,
  onClose,
}: {
  project: Project;
  fromId: string | null;
  toId: string | null;
  versions: SceneVersion[] | undefined;
  onClose: () => void;
}) {
  const toast = useToast();
  const asked = fromId !== null && toId !== null;
  const key = `${fromId}>${toId}`;
  const query = useGuardQuery(
    (g) => (fromId && toId ? g.scene.compare(project.id, fromId, toId) : Promise.resolve(null)),
    [project.id, fromId, toId],
    ['scene'],
  );
  // The answer for these two, in either order; an older answer stays hidden while the new one loads.
  const matches = (c: SceneComparison) => (c.from === fromId && c.to === toId) || (c.from === toId && c.to === fromId);
  const data = query.data && asked && matches(query.data) ? query.data : undefined;
  const refused = asked && query.state === 'error' && (query.error?.code === 'not-found' || query.error?.code === 'invalid-input');

  const reported = useRef<string | null>(null);
  useEffect(() => {
    if (!asked) reported.current = null;
  }, [asked]);
  useEffect(() => {
    if (!refused || reported.current === key) return;
    reported.current = key;
    toast.show(query.error?.code === 'invalid-input' ? query.error.message : 'That version is not in this Project.', 'danger');
    onClose();
  }, [refused, key, query.error, toast, onClose]);

  const name = (id: string | null) => versions?.find((v) => v.id === id);
  const older = name(data?.from ?? fromId);
  const newer = name(data?.to ?? toId);

  return (
    <Sheet
      open={asked && !refused}
      onClose={onClose}
      dataSheet="compare"
      width={620}
      label="What changed"
      title={older && newer ? `v${older.version} to v${newer.version}` : 'Between two versions'}
    >
      <div className="compare">
        {older && newer && (
          <p className="compare__summary">
            From <span className="scene-views__file">{older.fileName}</span> to <span className="scene-views__file">{newer.fileName}</span>.
          </p>
        )}
        <QueryBoundary query={{ ...query, data }} label="Loading what changed" skeleton={<Skeleton lines={6} />}>
          {(comparison) => <Rows comparison={comparison} project={project} />}
        </QueryBoundary>
      </div>
    </Sheet>
  );
}
