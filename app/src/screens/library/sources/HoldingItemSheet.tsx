import { useEffect, useState } from 'react';
import type { HoldingItemDetail, LicenceNote } from '../../../guard/types';
import { useGuardAction, useGuardQuery } from '../../../guard/react';
import { formatBytes } from '../../../lib/format';
import {
  Button,
  ConfirmDialog,
  KeyValue,
  Notice,
  QueryBoundary,
  SectionLabel,
  Sheet,
  Skeleton,
  StatusDot,
  Tag,
  TextField,
  When,
  useToast,
  useUnknownId,
} from '../../../components';
import { CHECKS_FIRST, checkStateDot, holdingStateDot, kindText } from '../libraryText';
import { CHECK_PURPOSE, FAILED_DISCARD_ONLY, NOTE_FIRST, arrivalSentence, holdingOriginLabels } from './sourcesText';

const noteComplete = (note: LicenceNote | null) => Boolean(note && note.source.trim() && note.licence.trim() && note.date);

/** Why "File into the Library" is not available yet, or null. */
export function filingReason(item: { state: HoldingItemDetail['state']; licenceNote: LicenceNote | null }): string | null {
  if (item.state !== 'passed') return CHECKS_FIRST;
  if (!noteComplete(item.licenceNote)) return NOTE_FIRST;
  return null;
}

/** One file in the Holding Folder: how it arrived, every check, the facts, and its Licence Note. */
export function HoldingItemSheet({ holdingId, onClose }: { holdingId: string; onClose: () => void }) {
  const [leaving, setLeaving] = useState(false);
  const query = useGuardQuery((g) => g.library.holdingItem(holdingId), [holdingId], ['library', 'max']);
  const unknown = useUnknownId(holdingId, query, 'That file is not in the Holding Folder.', onClose, leaving);
  if (unknown && !leaving) return null;
  const item = query.data?.id === holdingId ? query.data : undefined;

  return (
    <Sheet open onClose={onClose} title={item?.fileName ?? 'Holding Folder item'} label="Holding Folder" side="right" width={600} dataSheet="holding-item">
      <QueryBoundary query={{ ...query, data: item }} label="Loading the file" skeleton={<Skeleton lines={8} />}>
        {(detail) => <HoldingBody item={detail} onLeave={setLeaving} onClose={onClose} />}
      </QueryBoundary>
    </Sheet>
  );
}

function HoldingBody({ item, onLeave, onClose }: { item: HoldingItemDetail; onLeave: (leaving: boolean) => void; onClose: () => void }) {
  const toast = useToast();
  const overall = holdingStateDot[item.state];
  const file = useGuardAction((g, id: string) => g.library.fileIntoLibrary(id));
  const discard = useGuardAction(async (g, id: string) => {
    await g.library.discard(id);
    return true;
  });
  const [confirming, setConfirming] = useState(false);

  const onFile = async () => {
    onLeave(true);
    const result = await file.run(item.id);
    if (!result) onLeave(false);
    if (result) {
      onClose();
      toast.show(`${result.name} is filed into the Library, with its Licence Note.`, 'ok');
    }
  };

  const onDiscard = async () => {
    onLeave(true);
    const done = await discard.run(item.id);
    setConfirming(false);
    if (!done) onLeave(false);
    if (done) {
      onClose();
      toast.show(`${item.fileName} is discarded. Nothing reached the Library.`, 'info');
    }
  };

  return (
    <div className="holding-sheet">
      <div className="holding-sheet__head">
        <StatusDot tone={overall.tone} label={overall.label} />
        <span className="holding-sheet__meta">
          {kindText[item.kind]} · <span className="num">{formatBytes(item.sizeBytes)}</span> · arrived <When iso={item.arrivedAt} />
        </span>
      </div>

      <section className="holding-sheet__section" aria-label="How it arrived">
        <SectionLabel as="h3">How it arrived</SectionLabel>
        <p>
          <Tag>{holdingOriginLabels[item.origin]}</Tag>
        </p>
        <p>{arrivalSentence(item)}</p>
      </section>

      <section className="holding-sheet__section" aria-label="Checks">
        <SectionLabel as="h3">Checks</SectionLabel>
        <ul className="holding-sheet__checks" aria-label={`Checks for ${item.fileName}`}>
          {item.checkDetail.map((check) => {
            const dot = checkStateDot[check.state];
            const waitsForMax = check.needsMax && (check.state === 'waiting' || check.state === 'running');
            return (
              <li key={check.name} className={`holding-sheet__check holding-sheet__check--${check.state}`} data-check={check.name}>
                <div className="holding-sheet__check-head">
                  <span className="holding-sheet__check-name">{check.name}</span>
                  {waitsForMax && <Tag tone="warning">Needs 3ds Max</Tag>}
                  <StatusDot tone={dot.tone} label={dot.label} />
                </div>
                {CHECK_PURPOSE[check.name] && <p className="holding-sheet__check-purpose">{CHECK_PURPOSE[check.name]}</p>}
                {check.detail && <p className="holding-sheet__check-detail">{check.detail}</p>}
              </li>
            );
          })}
        </ul>
      </section>

      <section className="holding-sheet__section" aria-label="Facts">
        <SectionLabel as="h3">{item.kind === 'asset' ? 'Asset facts' : 'Maps and resolution'}</SectionLabel>
        {item.facts.length === 0 ? (
          <p className="tone-muted">
            {item.state === 'failed' ? 'No facts: the checks stopped when one failed.' : 'The facts appear here when the checks finish.'}
          </p>
        ) : (
          <KeyValue
            rows={item.facts.map((f) => ({
              label: f.label,
              value: (
                <span className="holding-sheet__fact">
                  {f.value}
                  {f.flag === 'warning' && <Tag tone="warning">Worth knowing</Tag>}
                </span>
              ),
            }))}
          />
        )}
      </section>

      {item.state === 'failed' && (
        <Notice tone="danger" title={FAILED_DISCARD_ONLY}>
          Nothing from it can reach the Library. Discard it, and download it again from its Source if you still need it.
        </Notice>
      )}

      <NoteForm item={item} />

      {(file.error || discard.error) && (
        <Notice tone="danger" title="The Guard refused it">
          {(file.error ?? discard.error)!.message}
        </Notice>
      )}

      <div className="holding-sheet__actions">
        <Button variant="primary" pending={file.pending} disabledReason={filingReason(item)} onClick={() => void onFile()}>
          File into the Library
        </Button>
        <Button variant="ghost" onClick={() => setConfirming(true)}>
          Discard
        </Button>
      </div>

      <ConfirmDialog
        open={confirming}
        title={`Discard ${item.fileName}?`}
        body="The file is deleted from the Holding Folder. Nothing from it reaches the Library."
        confirmLabel="Discard"
        tone="danger"
        pending={discard.pending}
        onConfirm={() => void onDiscard()}
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}

/** The Licence Note, editable while the file is in the Holding Folder. */
function NoteForm({ item }: { item: HoldingItemDetail }) {
  const toast = useToast();
  const note = item.licenceNote;
  const [source, setSource] = useState(note?.source ?? item.sourceName);
  const [licence, setLicence] = useState(note?.licence ?? '');
  const [account, setAccount] = useState(note?.account ?? '');
  const save = useGuardAction((g, next: LicenceNote) => g.library.setHoldingLicenceNote(item.id, next));

  useEffect(() => {
    setSource(note?.source ?? item.sourceName);
    setLicence(note?.licence ?? '');
    setAccount(note?.account ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id]);

  const changed = source !== (note?.source ?? '') || licence !== (note?.licence ?? '') || account !== (note?.account ?? '');
  const complete = noteComplete(note);

  const onSave = async () => {
    const saved = await save.run({ source, licence, account: account.trim() || null, date: note?.date ?? '' });
    if (saved) toast.show('Licence Note saved.', 'ok');
  };

  return (
    <section className="holding-sheet__section" aria-label="Licence Note">
      <SectionLabel as="h3">Licence Note</SectionLabel>
      {!complete && (
        <Notice tone="warning" title="The Licence Note is not complete">
          It needs where the file came from and its licence before it can be filed into the Library.
        </Notice>
      )}
      <div className="holding-sheet__note">
        <TextField label="Source" value={source} onChange={setSource} size="sm" />
        <TextField label="Licence" value={licence} onChange={setLicence} size="sm" />
        <TextField label="Account" value={account} onChange={setAccount} size="sm" hint="Empty when none was needed." />
        <p className="holding-sheet__note-date">
          Dated {note?.date ? <When iso={note.date} /> : 'today, when it is saved'}
        </p>
      </div>
      {save.error && <p className="field__error">{save.error.message}</p>}
      {changed && (
        <div>
          <Button size="sm" pending={save.pending} onClick={() => void onSave()}>
            Save the Licence Note
          </Button>
        </div>
      )}
    </section>
  );
}
