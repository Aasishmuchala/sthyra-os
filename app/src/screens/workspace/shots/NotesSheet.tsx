// "Add client notes": paste what the client wrote, then decide item by item which camera's notes it joins.
// Reading is reading: nothing in the scene changes. Acting on a note goes through Chat from the shot sheet.

import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Camera } from 'lucide-react';
import type { IntakeItem, NotesIntake, Project, Shot } from '../../../guard/types';
import { GuardError } from '../../../guard/types';
import { useGuard, useGuardQuery } from '../../../guard/react';
import { plural } from '../../../lib/format';
import {
  Button,
  EmptyState,
  Notice,
  QueryBoundary,
  SectionLabel,
  Select,
  Sheet,
  Skeleton,
  Steps,
  Tag,
  TextArea,
  TextField,
  When,
  useToast,
} from '../../../components';
import { NO_CAMERA_GROUP, NOTES_READ_ONLY, NOTES_SAMPLE_ONLY, conflictText, workKindText } from './shotText';
import { archivedReason } from '../../../guard/labels';

const STEPS = [
  { id: 'paste', label: 'Paste' },
  { id: 'read', label: 'Read' },
];

const message = (error: unknown) => (error instanceof GuardError || error instanceof Error ? error.message : 'The Guard did not answer.');

export function NotesSheet({ project, onClose }: { project: Project; onClose: () => void }) {
  const guard = useGuard();
  const toast = useToast();
  const query = useGuardQuery(
    async (g) => {
      const [intakes, shots] = await Promise.all([g.shots.intake(project.id), g.shots.list(project.id)]);
      return { intakes, shots };
    },
    [project.id],
    ['shots'],
  );
  const [current, setCurrent] = useState<NotesIntake | null>(null);
  const [text, setText] = useState('');
  const [from, setFrom] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  // Items given a camera in this sheet stay in "No camera named", so nothing jumps while the person works.
  const [chosen, setChosen] = useState<string[]>([]);

  // An unfinished reading is picked up where it was left.
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current || !query.data) return;
    resumed.current = true;
    const open = query.data.intakes.find((i) => i.items.some((item) => item.state === 'proposed'));
    if (open) setCurrent(open);
  }, [query.data]);

  const act = async (key: string, run: () => Promise<NotesIntake>) => {
    setBusy(key);
    try {
      setCurrent(await run());
    } catch (error) {
      toast.show(message(error), 'danger');
    } finally {
      setBusy(null);
    }
  };

  const fillSample = async () => {
    setBusy('sample');
    try {
      setText(await guard.shots.sampleNotes());
      if (!from.trim()) setFrom('Trifecta design team');
    } catch (error) {
      toast.show(message(error), 'danger');
    } finally {
      setBusy(null);
    }
  };

  const read = () => act('read', () => guard.shots.readNotes(project.id, { text, from }));

  const startAgain = () => {
    setCurrent(null);
    setChosen([]);
    setText('');
  };

  const step = current ? 'read' : 'paste';
  const counts = current
    ? {
        accepted: current.items.filter((i) => i.state === 'accepted').length,
        skipped: current.items.filter((i) => i.state === 'skipped').length,
        left: current.items.filter((i) => i.state === 'proposed').length,
      }
    : null;
  const hasCameras = (query.data?.shots.length ?? 0) > 0;

  const footer = !query.data || !hasCameras ? undefined : current && counts ? (
    <div className="notes-sheet__foot">
      <p className="notes-sheet__counts num" data-testid="intake-counts">
        {counts.accepted} accepted · {counts.skipped} skipped · {counts.left} left
      </p>
      <div className="notes-sheet__foot-actions">
        <Button variant="ghost" onClick={startAgain}>
          Read other notes
        </Button>
        <Button variant="primary" onClick={onClose}>
          Done
        </Button>
      </div>
    </div>
  ) : (
    <div className="notes-sheet__foot">
      <span />
      <Button
        variant="primary"
        onClick={() => void read()}
        pending={busy === 'read'}
        disabledReason={archivedReason(project) ?? (text.trim() ? null : 'Paste the client’s notes first.')}
      >
        Read the notes
      </Button>
    </div>
  );

  return (
    <Sheet open onClose={onClose} title="Client notes" label="Shots" side="right" width={640} dataSheet="notes" footer={footer}>
      <QueryBoundary query={query} label="Loading the shot book" skeleton={<Skeleton lines={6} />}>
        {({ shots }) =>
          shots.length === 0 ? (
            <EmptyState
              icon={Camera}
              title="No cameras to file notes against"
              text="Client notes are filed against the cameras in the shot book. Once a camera has been rendered, its notes can be read in here."
            />
          ) : (
            <div className="notes-sheet">
              <Steps label="Reading client notes" steps={STEPS} current={step} />
              {current ? (
                <ReadStep
                  intake={current}
                  shots={shots}
                  busy={busy}
                  chosen={chosen}
                  onAssign={(item, camera) => {
                    setChosen((ids) => (ids.includes(item.id) ? ids : [...ids, item.id]));
                    void act(item.id, () => guard.shots.assignCamera(current.id, item.id, camera));
                  }}
                  onAccept={(item) => void act(item.id, () => guard.shots.acceptItem(current.id, item.id))}
                  onSkip={(item) => void act(item.id, () => guard.shots.skipItem(current.id, item.id))}
                />
              ) : (
                <div className="notes-paste">
                  <TextArea
                    label="Client notes"
                    value={text}
                    onChange={setText}
                    rows={8}
                    placeholder="Paste the client’s email or comments here, one note per line."
                  />
                  <div className="notes-paste__row">
                    <TextField label="From" value={from} onChange={setFrom} placeholder="Who sent them" />
                    <Button variant="secondary" onClick={() => void fillSample()} pending={busy === 'sample'}>
                      Use the sample notes
                    </Button>
                  </div>
                  <p className="notes-sheet__quiet">{NOTES_READ_ONLY}</p>
                </div>
              )}
              <p className="notes-sheet__quiet notes-sheet__sample">{NOTES_SAMPLE_ONLY}</p>
            </div>
          )
        }
      </QueryBoundary>
    </Sheet>
  );
}

interface ReadStepProps {
  intake: NotesIntake;
  shots: Shot[];
  busy: string | null;
  chosen: string[];
  onAssign: (item: IntakeItem, camera: string) => void;
  onAccept: (item: IntakeItem) => void;
  onSkip: (item: IntakeItem) => void;
}

function ReadStep({ intake, shots, busy, chosen, onAssign, onAccept, onSkip }: ReadStepProps) {
  const inBook = (camera: string | null) => camera !== null && shots.some((s) => s.camera === camera);
  const unplaced = intake.items.filter((i) => !inBook(i.camera) || chosen.includes(i.id));
  const groups = shots
    .map((s) => ({ camera: s.camera, items: intake.items.filter((i) => i.camera === s.camera && !unplaced.includes(i)) }))
    .filter((g) => g.items.length > 0);

  const itemProps = { shots, busy, onAssign, onAccept, onSkip };

  return (
    <div className="notes-read">
      <p className="notes-read__from">
        {plural(intake.items.length, 'item')} from {intake.from} · <When iso={intake.receivedAt} />
      </p>
      {!intake.readInFull && (
        <Notice tone="info" title="Read line by line">
          Each line is one item. Its camera is taken from the line where it names one; choose a camera for the rest.
        </Notice>
      )}
      {intake.items.length === 0 && <EmptyState size="sm" title="Nothing was read" text="Paste the notes again with one note per line." />}
      {unplaced.length > 0 && (
        <section className="notes-group" aria-label={NO_CAMERA_GROUP} data-group="none">
          <SectionLabel as="h3" aside={<span className="num">{unplaced.length}</span>}>
            {NO_CAMERA_GROUP}
          </SectionLabel>
          <ul className="notes-group__items">
            {unplaced.map((item) => (
              <IntakeRow key={item.id} item={item} chooser {...itemProps} />
            ))}
          </ul>
        </section>
      )}
      {groups.map((group) => (
        <section key={group.camera} className="notes-group" aria-label={group.camera} data-group={group.camera}>
          <SectionLabel as="h3" aside={<span className="num">{group.items.length}</span>}>
            {group.camera}
          </SectionLabel>
          <ul className="notes-group__items">
            {group.items.map((item) => (
              <IntakeRow key={item.id} item={item} chooser={false} {...itemProps} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

interface IntakeRowProps {
  item: IntakeItem;
  chooser: boolean;
  shots: Shot[];
  busy: string | null;
  onAssign: (item: IntakeItem, camera: string) => void;
  onAccept: (item: IntakeItem) => void;
  onSkip: (item: IntakeItem) => void;
}

function IntakeRow({ item, chooser, shots, busy, onAssign, onAccept, onSkip }: IntakeRowProps) {
  const target = item.camera ? (shots.find((s) => s.camera === item.camera) ?? null) : null;
  const pending = busy === item.id;
  return (
    <li className="intake-item" data-item={item.id} data-state={item.state}>
      <p className="intake-item__text">“{item.text}”</p>
      <div className="intake-item__meta">
        <Tag>{workKindText[item.workKind]}</Tag>
        {item.proposedStep && <span className="intake-item__step">Proposed step: {item.proposedStep}</span>}
      </div>
      {item.conflict && (
        <Notice tone="warning" className="shot-note__conflict">
          {conflictText(item.conflict)}
        </Notice>
      )}
      {item.state === 'proposed' && (
        <div className="intake-item__actions">
          {chooser && (
            <Select
              label="Camera"
              size="sm"
              className="intake-item__camera"
              value={target ? target.camera : ''}
              disabled={pending}
              onChange={(camera) => {
                if (camera) onAssign(item, camera);
              }}
              options={[{ value: '', label: 'Choose a camera', disabled: true }, ...shots.map((s) => ({ value: s.camera, label: s.camera }))]}
            />
          )}
          <div className="intake-item__buttons">
            <Button
              size="sm"
              variant="primary"
              pending={pending}
              disabledReason={target ? null : 'Choose a camera first.'}
              onClick={() => onAccept(item)}
            >
              Accept
            </Button>
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => onSkip(item)}>
              Skip
            </Button>
          </div>
        </div>
      )}
      {item.state === 'accepted' && target && (
        <p className="intake-item__result">
          Added to{' '}
          <Link className="text-link" to={`?shot=${target.id}`}>
            {target.camera}
          </Link>
        </p>
      )}
      {item.state === 'skipped' && <p className="intake-item__result is-skipped">Skipped</p>}
    </li>
  );
}
