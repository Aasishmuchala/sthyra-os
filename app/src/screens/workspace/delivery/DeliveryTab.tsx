// Delivery: what Desk says is due, client review hand-offs, the delivery pack, and archive.
// Each section loads on its own; the screen is ready once all of them have answered once.

import { useId, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Archive, CalendarClock, MessagesSquare, Send } from 'lucide-react';
import type { Change, DeskView, Project, ReviewHandoff } from '../../../guard/types';
import { archivedReason, deadlineStateLabels, deskTaskStateLabels, reviewHandoffStateLabels } from '../../../guard/labels';
import { useGuard, useGuardAction, useGuardQuery, type GuardQuery } from '../../../guard/react';
import { useProject } from '../../../shell/WorkspaceLayout';
import { dayLabel, plural } from '../../../lib/format';
import {
  Button,
  ConfirmDialog,
  DataTable,
  EmptyState,
  Notice,
  QueryBoundary,
  Screen,
  Skeleton,
  StatusDot,
  Tag,
  When,
  useToast,
} from '../../../components';
import { DeliveryPackSection } from './DeliveryPack';
import { ReviewSheet } from './ReviewSheet';
import { ARCHIVE_LIBRARY_SENTENCE, ARCHIVE_SENTENCE, DESK_SENTENCE, PACK_SENTENCE, REVIEW_SENTENCE } from './deliveryText';
import './DeliveryTab.css';

export function DeliveryTab() {
  const project = useProject();
  const desk = useGuardQuery((g) => g.projects.desk(project.id), [project.id], ['projects']);
  const reviews = useGuardQuery((g) => g.delivery.reviews(project.id), [project.id], ['delivery']);
  const pack = useGuardQuery((g) => g.delivery.pack(project.id), [project.id], ['delivery', 'pictures', 'library', 'changes', 'history']);
  const changes = useGuardQuery((g) => g.changes.list(project.id), [project.id], ['changes']);
  const settled = [desk, reviews, pack, changes].every((q) => q.data !== undefined || q.state === 'error');
  const [reviewing, setReviewing] = useState(false);

  return (
    <>
      <Screen id="delivery" state={settled ? 'ready' : 'loading'}>
        <div className="delivery">
          <DeskSection desk={desk} />
          <DeliverySection
            title="Client review"
            sentence={REVIEW_SENTENCE}
            name="review"
            aside={
              <Button size="sm" icon={Send} disabledReason={archivedReason(project)} onClick={() => setReviewing(true)}>
                Send for review
              </Button>
            }
          >
            <QueryBoundary query={reviews} label="Loading the review hand-offs" skeleton={<Skeleton lines={3} />}>
              {(list) => <ReviewList reviews={list} />}
            </QueryBoundary>
          </DeliverySection>
          <DeliverySection title="Delivery pack" sentence={PACK_SENTENCE} name="pack">
            <DeliveryPackSection project={project} pack={pack} />
          </DeliverySection>
          <ArchiveSection project={project} changes={changes} />
        </div>
      </Screen>
      {reviewing && <ReviewSheet project={project} onClose={() => setReviewing(false)} />}
    </>
  );
}

export function DeliverySection({
  title,
  sentence,
  name,
  aside,
  children,
}: {
  title: string;
  sentence: ReactNode;
  name: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    <section className="delivery-section" aria-labelledby={headingId} data-section={name}>
      <header className="delivery-section__header">
        <div className="delivery-section__titles">
          <h2 id={headingId} className="delivery-section__heading">
            {title}
          </h2>
          {sentence && <p className="delivery-section__sentence">{sentence}</p>}
        </div>
        {aside && <div className="delivery-section__aside">{aside}</div>}
      </header>
      {children}
    </section>
  );
}

// From Desk

const deadlineTone = { ahead: 'neutral', 'due-soon': 'warning', late: 'danger', done: 'ok' } as const;
const taskTone = { 'to-do': 'neutral', doing: 'accent', done: 'ok' } as const;

function DeskSection({ desk }: { desk: GuardQuery<DeskView> }) {
  return (
    <DeliverySection title="From Desk" sentence={DESK_SENTENCE} name="desk">
      <QueryBoundary query={desk} label="Reading Sthyra Desk" skeleton={<Skeleton lines={4} />}>
        {(view) => (view.linked ? <DeskLists view={view} /> : <DeskNotLinked />)}
      </QueryBoundary>
    </DeliverySection>
  );
}

function DeskNotLinked() {
  return (
    <EmptyState
      size="sm"
      icon={CalendarClock}
      title="Not linked to Sthyra Desk"
      text="When this Project is linked in Sthyra Desk, its deadlines and tasks appear here, read-only."
    />
  );
}

function DeskLists({ view }: { view: DeskView }) {
  const guard = useGuard();
  const now = guard.now();
  return (
    <div className="desk">
      <p className="desk__read">
        {view.deskProjectName && <span className="desk__name">{view.deskProjectName}</span>}
        <span data-testid="desk-read">
          Read from Sthyra Desk <When iso={view.readAt} />. Edit them there.
        </span>
      </p>
      <div className="desk__columns">
        <div className="desk__column">
          <h3 className="delivery-subheading">Deadlines</h3>
          {view.deadlines.length === 0 ? (
            <p className="tone-muted">No deadlines in Desk.</p>
          ) : (
            <ul className="desk-deadlines" aria-label="Deadlines">
              {view.deadlines.map((d) => (
                <li key={d.id} className="desk-deadline" data-state={d.state}>
                  <span className="desk-deadline__day num">{dayLabel(d.dueAt, now)}</span>
                  <span className="desk-deadline__title">{d.title}</span>
                  <Tag tone={deadlineTone[d.state]}>{deadlineStateLabels[d.state]}</Tag>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="desk__column">
          <h3 className="delivery-subheading">Tasks</h3>
          <DataTable
            caption="Tasks from Sthyra Desk"
            density="compact"
            rows={view.tasks}
            rowKey={(t) => t.id}
            rowMuted={(t) => t.state === 'done'}
            empty={<span className="tone-muted">No tasks in Desk.</span>}
            columns={[
              { key: 'title', header: 'Task', render: (t) => t.title },
              { key: 'who', header: 'Who', width: 90, render: (t) => t.assignee },
              { key: 'due', header: 'Due', width: 150, render: (t) => (t.dueAt ? <span className="num">{dayLabel(t.dueAt, now)}</span> : <span className="tone-muted">No date</span>) },
              { key: 'state', header: 'State', width: 80, render: (t) => <StatusDot tone={taskTone[t.state]} label={deskTaskStateLabels[t.state]} /> },
            ]}
          />
        </div>
      </div>
    </div>
  );
}

// Client review

const reviewTone = { sent: 'accent', 'comments-in': 'warning', closed: 'neutral' } as const;

function ReviewList({ reviews }: { reviews: ReviewHandoff[] }) {
  if (reviews.length === 0) {
    return (
      <EmptyState
        size="sm"
        icon={MessagesSquare}
        title="Nothing sent for review yet"
        text="Pictures sent for client review through Sthyra Desk appear here, with how many comments came back."
      />
    );
  }
  return (
    <DataTable
      caption="Client review hand-offs"
      density="compact"
      rows={reviews}
      rowKey={(r) => r.id}
      columns={[
        { key: 'when', header: 'Sent', width: 110, render: (r) => <When iso={r.sentAt} /> },
        { key: 'by', header: 'By', width: 90, render: (r) => r.sentBy },
        { key: 'pictures', header: 'Pictures', render: (r) => <span className="review-pictures">{r.pictureTitles.join(', ')}</span> },
        { key: 'state', header: 'State', width: 130, render: (r) => <StatusDot tone={reviewTone[r.state]} label={reviewHandoffStateLabels[r.state]} /> },
        { key: 'comments', header: 'Comments', width: 100, align: 'right', render: (r) => <span className="num">{r.comments}</span> },
      ]}
    />
  );
}

// Archive

const UNSETTLED: Change['state'][] = ['awaiting-approval', 'applying', 'awaiting-verdict'];

function ArchiveSection({ project, changes }: { project: Project; changes: GuardQuery<Change[]> }) {
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const archive = useGuardAction((g) => g.projects.archive(project.id));
  const restore = useGuardAction((g) => g.projects.restoreFromArchive(project.id));

  const doArchive = async () => {
    const done = await archive.run();
    setAsking(false);
    if (done) {
      toast.show(`${project.name} is archived. ${ARCHIVE_LIBRARY_SENTENCE}`, 'ok');
    }
  };

  // The Guard's refusal names the Changes still waiting; show each as a link to its decision.
  const error = archive.error;
  const shown = error
    ? { message: error.message, changeIds: Array.isArray(error.details?.changeIds) ? (error.details.changeIds as string[]) : [] }
    : null;
  const titleOf = (id: string) => changes.data?.find((c) => c.id === id)?.title ?? null;
  const waitingNow = (changes.data ?? []).filter((c) => UNSETTLED.includes(c.state)).length;

  return (
    <DeliverySection title="Archive" sentence={ARCHIVE_SENTENCE} name="archive">
      {project.archived ? (
        <div className="archive-row">
          <p className="archive-row__text">
            <Tag tone="warning" icon={Archive}>
              Archived
            </Tag>{' '}
            Archived <When iso={project.archivedAt ?? project.lastActivityAt} />. Nothing can be asked of it until it is brought back.
          </p>
          <Button
            size="sm"
            pending={restore.pending}
            onClick={async () => {
              archive.clearError();
              const back = await restore.run();
              if (back) toast.show(`${back.name} is back. Work can be asked of it again.`, 'ok');
            }}
          >
            Bring back from archive
          </Button>
        </div>
      ) : (
        <div className="archive-row">
          <p className="archive-row__text">{ARCHIVE_LIBRARY_SENTENCE}</p>
          <Button
            size="sm"
            variant="secondary"
            icon={Archive}
            onClick={() => {
              archive.clearError();
              setAsking(true);
            }}
          >
            Archive this Project
          </Button>
        </div>
      )}
      {restore.error && <Notice tone="danger">{restore.error.message}</Notice>}
      {shown && !project.archived && (
        <Notice tone="danger" title={`${project.name} cannot be archived yet`} testId="archive-refused">
          <p>{shown.message}</p>
          {shown.changeIds.length > 0 && (
            <ul className="archive-waiting">
              {shown.changeIds.map((id) => (
                <li key={id}>
                  <Link className="text-link" to={`/projects/${project.id}/chat?change=${id}`}>
                    {id}
                  </Link>
                  {titleOf(id) && <span className="archive-waiting__title"> {titleOf(id)}</span>}
                </li>
              ))}
            </ul>
          )}
        </Notice>
      )}
      <ConfirmDialog
        open={asking}
        title={`Archive ${project.name}?`}
        confirmLabel="Archive"
        pending={archive.pending}
        onCancel={() => setAsking(false)}
        onConfirm={doArchive}
        body={
          <>
            <p>Nothing can be asked of it until it is brought back. Its folders, History, pictures and delivery packs stay where they are.</p>
            <p>{ARCHIVE_LIBRARY_SENTENCE}</p>
            {waitingNow > 0 && (
              <p className="tone-warning">
                {plural(waitingNow, 'Change')} still {waitingNow === 1 ? 'waits' : 'wait'}. The Guard refuses to archive until {waitingNow === 1 ? 'it is' : 'they are'} settled.
              </p>
            )}
          </>
        }
      />
    </DeliverySection>
  );
}
