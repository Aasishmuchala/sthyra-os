// The shot sheet's Review and Renders sections: a render review by the Creative Director, which is advice only,
// and the camera's render versions, two of which can be put side by side.

import { useState } from 'react';
import { Check, ImageOff, ScanEye, X } from 'lucide-react';
import type { Project, Shot, ShotRender, ShotReview, ShotReviewNote } from '../../../guard/types';
import { GuardError } from '../../../guard/types';
import { useGuard, useGuardQuery } from '../../../guard/react';
import {
  Button,
  Checkbox,
  CompareFrame,
  EmptyState,
  KeyValue,
  Picture,
  QueryBoundary,
  SectionLabel,
  Skeleton,
  StatusDot,
  Tag,
  When,
  useToast,
} from '../../../components';
import { REVIEW_ADVICE_ONLY, REVIEW_NDA_REASON, againstText, reviewTopicText, reviewWeightText } from './shotText';
import { archivedReason } from '../../../guard/labels';

const message = (error: unknown) => (error instanceof GuardError || error instanceof Error ? error.message : 'The Guard did not answer.');

export function ReviewSection({ shot, project }: { shot: Shot; project: Project }) {
  const guard = useGuard();
  const toast = useToast();
  const query = useGuardQuery((g) => g.shots.review(shot.id), [shot.id], ['shots']);
  const [asking, setAsking] = useState(false);
  const [busyNote, setBusyNote] = useState<string | null>(null);
  const ndaReason = project.setting === 'nda' ? REVIEW_NDA_REASON : null;

  const ask = async () => {
    setAsking(true);
    try {
      await guard.shots.requestReview(shot.id);
      toast.show(`${shot.camera} was reviewed. Advice only.`, 'ok');
    } catch (error) {
      toast.show(message(error), 'danger');
    } finally {
      setAsking(false);
    }
  };

  const decide = async (review: ShotReview, note: ShotReviewNote, state: 'agreed' | 'dismissed') => {
    setBusyNote(note.id);
    try {
      await guard.shots.setReviewNoteState(review.id, note.id, state);
    } catch (error) {
      toast.show(message(error), 'danger');
    } finally {
      setBusyNote(null);
    }
  };

  const askButton = (label: string, variant: 'secondary' | 'ghost') => (
    <Button size="sm" variant={variant} icon={ScanEye} pending={asking} disabledReason={archivedReason(project) ?? ndaReason} onClick={() => void ask()}>
      {label}
    </Button>
  );

  return (
    <section className="shot-sheet__section" aria-label="Review" data-section="review">
      <SectionLabel as="h3" aside={query.data && !ndaReason ? askButton('Ask again', 'ghost') : undefined}>
        Review
      </SectionLabel>
      <QueryBoundary query={query} label="Loading the review" skeleton={<Skeleton lines={3} />}>
        {(review) =>
          review === null ? (
            <EmptyState
              size="sm"
              icon={ScanEye}
              title="No review yet"
              text="A review compares this render with the Project’s references and Standing Rules, and notes what is worth a look."
              action={askButton('Ask for a review', 'secondary')}
            />
          ) : (
            <div className="shot-review">
              <KeyValue
                rows={[
                  { label: 'Compared against', value: againstText(review.against) },
                  {
                    label: 'References',
                    value: review.against.references.length ? review.against.references.join(', ') : 'None in this Project',
                  },
                  { label: 'Reviewed', value: <When iso={review.reviewedAt} /> },
                ]}
              />
              <ul className="shot-review__notes">
                {review.notes.map((note) => (
                  <li key={note.id} className="shot-review__note" data-note={note.id} data-state={note.state}>
                    <div className="shot-review__head">
                      <Tag>{reviewTopicText[note.topic]}</Tag>
                      <Tag tone={note.weight === 'worth-a-look' ? 'warning' : 'neutral'}>{reviewWeightText[note.weight]}</Tag>
                    </div>
                    <p className="shot-review__text">{note.text}</p>
                    {note.state === 'open' ? (
                      <div className="shot-review__actions">
                        <Button
                          size="sm"
                          icon={Check}
                          disabled={busyNote === note.id}
                          onClick={() => void decide(review, note, 'agreed')}
                        >
                          Agree
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={X}
                          disabled={busyNote === note.id}
                          onClick={() => void decide(review, note, 'dismissed')}
                        >
                          Dismiss
                        </Button>
                      </div>
                    ) : (
                      <StatusDot tone={note.state === 'agreed' ? 'ok' : 'neutral'} label={note.state === 'agreed' ? 'Agreed' : 'Dismissed'} />
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )
        }
      </QueryBoundary>
      <p className="shot-sheet__quiet">{REVIEW_ADVICE_ONLY}</p>
    </section>
  );
}

export function RendersSection({ shot }: { shot: Shot }) {
  const query = useGuardQuery((g) => g.shots.renders(shot.id), [shot.id], ['shots']);
  const [picked, setPicked] = useState<number[]>([]);

  const toggle = (version: number, on: boolean) =>
    setPicked((list) => {
      const without = list.filter((v) => v !== version);
      if (!on) return without;
      // Two at most: ticking a third lets go of the one ticked first.
      return [...without, version].slice(-2);
    });

  return (
    <section className="shot-sheet__section" aria-label="Renders" data-section="renders">
      <QueryBoundary query={query} label="Loading the renders" skeleton={<Skeleton lines={3} />}>
        {(renders) => {
          const pair = renders.filter((r) => picked.includes(r.version)).sort((a, b) => a.version - b.version);
          return (
            <>
              <SectionLabel as="h3" aside={<span className="shot-sheet__count num">{renders.length}</span>}>
                Renders
              </SectionLabel>
              {renders.length === 0 ? (
                <EmptyState
                  size="sm"
                  icon={ImageOff}
                  title={`No renders of ${shot.camera} yet`}
                  text="Each render of this camera is listed here, newest first, once it has finished."
                />
              ) : (
                <>
                  <p className="shot-sheet__quiet">
                    {renders.length === 1 ? 'Only one version so far.' : 'Tick two versions to put them side by side.'}
                  </p>
                  <ul className="shot-renders">
                    {renders.map((r) => (
                      <RenderRow
                        key={r.version}
                        render={r}
                        camera={shot.camera}
                        checked={picked.includes(r.version)}
                        canCompare={renders.length > 1}
                        onToggle={(on) => toggle(r.version, on)}
                      />
                    ))}
                  </ul>
                  {pair.length === 2 && (
                    <div className="shot-renders__compare" data-testid="renders-compare">
                      <p className="shot-sheet__quiet">
                        Version {pair[0].version} on the left, version {pair[1].version} on the right.
                      </p>
                      <CompareFrame
                        before={pair[0].media}
                        after={pair[1].media}
                        labels={[`v${pair[0].version}`, `v${pair[1].version}`]}
                        subject="render"
                      />
                    </div>
                  )}
                </>
              )}
            </>
          );
        }}
      </QueryBoundary>
    </section>
  );
}

function RenderRow({
  render,
  camera,
  checked,
  canCompare,
  onToggle,
}: {
  render: ShotRender;
  camera: string;
  checked: boolean;
  canCompare: boolean;
  onToggle: (on: boolean) => void;
}) {
  return (
    <li className="shot-render" data-version={render.version}>
      <div className="shot-render__thumb">
        <Picture media={render.media} ratio="16/9" placeholderLabel={`${camera}, version ${render.version}`} />
      </div>
      <div className="shot-render__body">
        <p className="shot-render__name">
          Version {render.version}
          <span className="shot-render__file">{render.fileName}</span>
        </p>
        <p className="shot-render__meta">
          From {render.sceneFileName} · <When iso={render.renderedAt} />
        </p>
      </div>
      {canCompare && (
        <Checkbox className="shot-render__pick" label={
            <>
              Side by side<span className="sr-only">: version {render.version}</span>
            </>
          } checked={checked} onChange={onToggle} />
      )}
    </li>
  );
}
