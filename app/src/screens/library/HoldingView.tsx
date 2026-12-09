import { useState } from 'react';
import { FileArchive, FolderCheck } from 'lucide-react';
import type { HoldingItem } from '../../guard/types';
import { useGuardAction } from '../../guard/react';
import { formatBytes } from '../../lib/format';
import { Button, ConfirmDialog, EmptyState, StatusDot, When, useToast } from '../../components';
import { CHECKS_FIRST, HOLDING_LINE, checkStateDot, holdingStateDot, kindText } from './libraryText';

/** Every file from outside, waiting until its checks pass. */
export function HoldingView({ items }: { items: HoldingItem[] }) {
  const toast = useToast();
  const file = useGuardAction((g, id: string) => g.library.fileIntoLibrary(id));
  const discard = useGuardAction(async (g, id: string) => {
    await g.library.discard(id);
    return true;
  });
  const [filingId, setFilingId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<HoldingItem | null>(null);

  const fileItem = async (item: HoldingItem) => {
    setFilingId(item.id);
    const result = await file.run(item.id);
    setFilingId(null);
    if (result) toast.show(`${result.name} is filed into the Library, with its Licence Note.`, 'ok');
    else toast.show(CHECKS_FIRST, 'danger');
  };

  const confirmDiscard = async () => {
    if (!confirming) return;
    const done = await discard.run(confirming.id);
    if (done) toast.show(`${confirming.fileName} is discarded. Nothing reached the Library.`, 'info');
    else toast.show('The file could not be discarded.', 'danger');
    setConfirming(null);
  };

  return (
    <div className="holding">
      <p className="holding__line">{HOLDING_LINE}</p>
      {items.length === 0 ? (
        <EmptyState icon={FolderCheck} title="The Holding Folder is empty" text="Files downloaded from a Source wait here while they are checked." />
      ) : (
        <ul className="holding-list" aria-label="Holding Folder">
          {items.map((item) => {
            const overall = holdingStateDot[item.state];
            return (
              <li key={item.id} className="holding-card" data-holding={item.id} data-state={item.state}>
                <div className="holding-card__head">
                  <FileArchive className="holding-card__icon" size={18} strokeWidth={1.5} aria-hidden />
                  <div className="holding-card__titles">
                    <h3 className="holding-card__name">{item.fileName}</h3>
                    <p className="holding-card__meta">
                      {item.sourceName} · <When iso={item.arrivedAt} /> · <span className="num">{formatBytes(item.sizeBytes)}</span> ·{' '}
                      {kindText[item.kind]}
                    </p>
                  </div>
                  <StatusDot tone={overall.tone} label={overall.label} />
                </div>
                <ul className="holding-checks" aria-label={`Checks for ${item.fileName}`}>
                  {item.checks.map((check) => {
                    const dot = checkStateDot[check.state];
                    return (
                      <li key={check.name} className={`holding-check holding-check--${check.state}`}>
                        <span className="holding-check__name">{check.name}</span>
                        <StatusDot tone={dot.tone} label={dot.label} />
                        <span className="holding-check__detail">{check.detail ?? ''}</span>
                      </li>
                    );
                  })}
                </ul>
                <div className="holding-card__actions">
                  <Button
                    variant="primary"
                    size="sm"
                    pending={filingId === item.id}
                    disabledReason={item.state === 'passed' ? null : CHECKS_FIRST}
                    onClick={() => void fileItem(item)}
                  >
                    File into the Library
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setConfirming(item)}>
                    Discard
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <ConfirmDialog
        open={confirming !== null}
        title={confirming ? `Discard ${confirming.fileName}?` : 'Discard'}
        body="The file is deleted from the Holding Folder. Nothing from it reaches the Library."
        confirmLabel="Discard"
        tone="danger"
        pending={discard.pending}
        onConfirm={() => void confirmDiscard()}
        onCancel={() => setConfirming(null)}
      />
    </div>
  );
}
