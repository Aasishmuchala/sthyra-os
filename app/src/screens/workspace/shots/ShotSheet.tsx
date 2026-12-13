import { useState } from 'react';
import { Link } from 'react-router';
import { Check, MessageSquare } from 'lucide-react';
import type { ClientNote, Shot } from '../../../guard/types';
import { useGuardAction } from '../../../guard/react';
import { useProject } from '../../../shell/WorkspaceLayout';
import { Checkbox, EmptyState, KeyValue, Money, Notice, Panel, Picture, SectionLabel, Select, Sheet, StatusDot, When, useToast } from '../../../components';
import { conflictText, draftFor, hoursText, openNoteCount, roundsText, statusOrder, statusText, type ShotStatus } from './shotText';
import { RendersSection, ReviewSection } from './ShotReview';
import { archivedReason } from '../../../guard/labels';

interface ShotSheetProps {
  shot: Shot;
  attached: string | null;
  onClose: () => void;
}

/** One camera: the large render, its status, its cost ledger, its client notes, a review and its render versions. */
export function ShotSheet({ shot, attached, onClose }: ShotSheetProps) {
  // An archived Project takes no status or note change: the controls are closed and the reason is shown.
  const archived = archivedReason(useProject());
  const project = useProject();
  const toast = useToast();
  const setStatus = useGuardAction((g, id: string, status: ShotStatus) => g.shots.setStatus(id, status));
  const resolve = useGuardAction((g, shotId: string, noteId: string) => g.shots.resolveNote(shotId, noteId));
  const [pendingStatus, setPendingStatus] = useState<ShotStatus | null>(null);
  const [resolving, setResolving] = useState<string[]>([]);

  const stale = attached !== null && shot.renderedFromScene !== attached;
  const open = shot.notes.filter((n) => n.state === 'open');
  const done = shot.notes.filter((n) => n.state === 'done');

  const changeStatus = async (value: string) => {
    const status = value as ShotStatus;
    setPendingStatus(status);
    const result = await setStatus.run(shot.id, status);
    setPendingStatus(null);
    if (result) toast.show(`${shot.camera} is now ${statusText[status].toLowerCase()}.`, 'ok');
    else toast.show('The status could not be changed.', 'danger');
  };

  const markDone = async (note: ClientNote) => {
    setResolving((ids) => [...ids, note.id]);
    const result = await resolve.run(shot.id, note.id);
    setResolving((ids) => ids.filter((id) => id !== note.id));
    if (!result) toast.show('The note could not be marked done.', 'danger');
  };

  return (
    <Sheet open onClose={onClose} title={shot.camera} label="Shot" side="right" width={640} dataSheet="shot">
      <div className="shot-sheet">
        <div className="shot-sheet__picture">
          <Picture media={shot.latestRender} ratio="16/9" placeholderLabel={`No render of ${shot.camera} yet`} />
        </div>

        <div className="shot-sheet__status">
          <Select
            label="Status"
            value={pendingStatus ?? shot.status}
            onChange={changeStatus}
            options={statusOrder.map((s) => ({ value: s, label: statusText[s] }))}
            disabled={setStatus.pending || archived !== null}
          />
          {archived && <p className="tone-muted shot-sheet__archived">{archived}</p>}
          <div className="shot-sheet__scene">
            <p>
              Rendered from {shot.renderedFromScene} · <When iso={shot.renderedAt} />
            </p>
            {stale && <p className="shot-card__stale">{`The scene is now ${attached}`}</p>}
          </div>
        </div>

        <section className="shot-sheet__section" aria-label="Cost ledger">
          <SectionLabel as="h3">Cost ledger</SectionLabel>
          <KeyValue
            rows={[
              { label: 'AI spend', value: <Money cents={shot.aiSpendCents} /> },
              { label: 'Render hours', value: <span className="num">{hoursText(shot.renderHours)}</span> },
              { label: 'Revision rounds', value: <span className="num">{roundsText(shot.revisionRounds)}</span> },
              { label: 'Resolution', value: <span className="num">{shot.resolution}</span> },
            ]}
          />
        </section>

        <section className="shot-sheet__section" aria-label="Client notes">
          <SectionLabel as="h3" aside={<span className="shot-sheet__count num">{openNoteCount(shot)} open</span>}>
            Client notes
          </SectionLabel>
          {open.length === 0 ? (
            <EmptyState size="sm" icon={Check} title="No open client notes" text={done.length > 0 ? 'Every note on this camera is done.' : 'The client has not written about this camera.'} />
          ) : (
            <ul className="shot-notes">
              {open.map((note) => (
                <li key={note.id} className="shot-note">
                  <p className="shot-note__text">{note.text}</p>
                  <p className="shot-note__meta">
                    {note.from} · <When iso={note.receivedAt} />
                  </p>
                  {note.conflict && (
                    <Notice tone="warning" className="shot-note__conflict">
                      {conflictText(note.conflict)}
                    </Notice>
                  )}
                  <div className="shot-note__actions">
                    <Checkbox
                      className="shot-note__done"
                      label="Done"
                      checked={resolving.includes(note.id)}
                      disabled={resolving.includes(note.id) || archived !== null}
                      onChange={(checked) => {
                        if (checked) void markDone(note);
                      }}
                    />
                    <Link
                      className="text-link shot-note__chat"
                      to={`/projects/${shot.projectId}/chat?draft=${encodeURIComponent(draftFor(shot.camera, note))}`}
                    >
                      <MessageSquare size={13} strokeWidth={1.75} aria-hidden />
                      Take to Chat
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {done.length > 0 && (
            <Panel title="Done" count={done.length} collapsible defaultOpen={false} className="shot-notes__done">
              <ul className="shot-notes shot-notes--done">
                {done.map((note) => (
                  <li key={note.id} className="shot-note is-done">
                    <p className="shot-note__text">{note.text}</p>
                    <p className="shot-note__meta">
                      {note.from} · <When iso={note.receivedAt} />
                    </p>
                    <StatusDot tone="ok" label="Done" />
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </section>

        <ReviewSection shot={shot} project={project} />

        <RendersSection shot={shot} />
      </div>
    </Sheet>
  );
}
