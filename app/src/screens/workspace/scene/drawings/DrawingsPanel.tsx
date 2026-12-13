// Scene, Drawings: revised drawings from the architect, compared with the scene. Each difference is a fact a
// person marks; acting on one goes through Chat. Nothing here changes the scene.

import { Link } from 'react-router';
import { FileText, Lock, MessageSquare, PencilRuler } from 'lucide-react';
import type { DrawingDifference, DrawingDifferenceState, DrawingRevision, Project } from '../../../../guard/types';
import { useGuardAction, useGuardQuery } from '../../../../guard/react';
import { plural } from '../../../../lib/format';
import { EmptyState, Notice, QueryBoundary, SegmentedControl, Skeleton, Tag, When } from '../../../../components';
import { DRAWINGS_SENTENCE, differenceStateLabels, drawingStateLabels } from '../health/sceneText';
import './Drawings.css';
import { archivedReason } from '../../../../guard/labels';
import { useProject } from '../../../../shell/WorkspaceLayout';

const STATE_OPTIONS: { value: DrawingDifferenceState; label: string }[] = [
  { value: 'open', label: differenceStateLabels.open },
  { value: 'noted', label: differenceStateLabels.noted },
  { value: 'handled', label: differenceStateLabels.handled },
];

/** The difference in words, for the Chat composer. */
function draftFor(revision: DrawingRevision, d: DrawingDifference): string {
  const lock = d.locked ? ` It is in the Locked Set, so a person must unlock it before it can move or change shape.` : '';
  return `${revision.fileName} shows ${d.objectName}: ${d.what.toLowerCase()}, ${d.amountText}.${lock} What should we do?`;
}

function DifferenceRow({ projectId, revision, difference }: { projectId: string; revision: DrawingRevision; difference: DrawingDifference }) {
  const archived = archivedReason(useProject());
  const set = useGuardAction((g, state: DrawingDifferenceState) => g.scene.setDrawingDifferenceState(difference.id, state));
  const draft = `/projects/${projectId}/chat?draft=${encodeURIComponent(draftFor(revision, difference))}`;
  return (
    <li className={`difference difference--${difference.state}`} data-difference-id={difference.id} aria-label={difference.objectName}>
      <div className="difference__object">
        {difference.locked ? (
          <Lock size={13} strokeWidth={1.75} className="difference__lock" aria-label="In the Locked Set" role="img" />
        ) : (
          <span className="difference__lock" aria-hidden />
        )}
        <span className="difference__name">{difference.objectName}</span>
      </div>
      <p className="difference__what">
        {difference.what}
        <span className="tone-muted"> · {difference.amountText}</span>
      </p>
      <div className="difference__actions">
        <SegmentedControl
          label={`State of ${difference.objectName}`}
          size="sm"
          options={STATE_OPTIONS}
          value={difference.state}
          onChange={(state) => void set.run(state)}
          disabled={set.pending || archived !== null}
        />
        <Link className="text-link difference__chat" to={draft}>
          <MessageSquare size={13} strokeWidth={1.75} aria-hidden />
          Take to Chat
        </Link>
      </div>
      {set.error && <p className="tone-danger difference__error">{set.error.message}</p>}
    </li>
  );
}

function Revision({ projectId, revision }: { projectId: string; revision: DrawingRevision }) {
  const locked = revision.differences.filter((d) => d.locked).length;
  return (
    <section className="revision" aria-label={revision.fileName} data-revision-id={revision.id}>
      <header className="revision__head">
        <div className="revision__name">
          <FileText size={16} strokeWidth={1.75} aria-hidden className="revision__icon" />
          <h3 className="revision__file">{revision.fileName}</h3>
          <Tag tone={revision.state === 'compared' ? 'neutral' : 'warning'}>{drawingStateLabels[revision.state]}</Tag>
        </div>
        <p className="revision__meta tone-muted">
          From {revision.from} · received <When iso={revision.receivedAt} />
        </p>
      </header>
      {revision.state === 'waits-for-probe' ? (
        <p className="revision__waiting">Not compared yet. It waits on the one-day test named above.</p>
      ) : revision.differences.length === 0 ? (
        <p className="revision__waiting">No differences from the scene.</p>
      ) : (
        <>
          <p className="revision__count num">
            {plural(revision.differences.length, 'difference')}
            {locked > 0 && `, ${locked} on locked objects`}
          </p>
          <ul className="difference-list">
            {revision.differences.map((d) => (
              <DifferenceRow key={d.id} projectId={projectId} revision={revision} difference={d} />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

export function DrawingsPanel({ project }: { project: Project }) {
  const drawings = useGuardQuery((g) => g.scene.drawings(project.id), [project.id], ['scene', 'locked-set']);
  return (
    <div className="drawings">
      <Notice tone="info" testId="drawings-sentence">
        {DRAWINGS_SENTENCE}
      </Notice>
      <QueryBoundary query={drawings} label="Loading drawing revisions" skeleton={<Skeleton lines={5} />}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState
              icon={PencilRuler}
              title="No drawing revisions yet"
              text="When the architect sends a revised drawing for this Project, it is listed here and compared with the scene and its Locked Set."
            />
          ) : (
            <div className="revisions">
              {list.map((revision) => (
                <Revision key={revision.id} projectId={project.id} revision={revision} />
              ))}
            </div>
          )
        }
      </QueryBoundary>
    </div>
  );
}
