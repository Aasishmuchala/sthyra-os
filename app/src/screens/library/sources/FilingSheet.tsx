import { useState } from 'react';
import { Link } from 'react-router';
import { FileDown } from 'lucide-react';
import type { ByHandFile, HoldingItem, Source } from '../../../guard/types';
import { useGuardAction, useGuardQuery } from '../../../guard/react';
import { sourceClassLabels } from '../../../guard/labels';
import { formatBytes } from '../../../lib/format';
import {
  Button,
  EmptyState,
  Notice,
  QueryBoundary,
  SegmentedControl,
  Select,
  Sheet,
  Skeleton,
  Steps,
  TextField,
  useToast,
} from '../../../components';
import { SAMPLE_FILES_LINE } from './sourcesText';

type Step = 'file' | 'source' | 'done';

const STEPS: { id: Step; label: string }[] = [
  { id: 'file', label: 'Choose the file' },
  { id: 'source', label: 'Say where it came from' },
  { id: 'done', label: 'In the Holding Folder' },
];

const OTHER = 'other';

const kindOfFile: Record<ByHandFile['kind'], string> = {
  material: 'Material',
  asset: 'Asset',
  other: 'Not a material or an asset',
};

/** File a download by hand: choose the file, say where it came from, and it goes to the Holding Folder. */
export function FilingSheet({ preselectedSourceId, onClose }: { preselectedSourceId: string | null; onClose: () => void }) {
  const toast = useToast();
  const files = useGuardQuery((g) => g.library.byHandFiles(), [], ['library']);
  const sources = useGuardQuery((g) => g.library.sources(), [], ['library', 'hub']);
  const file = useGuardAction((g, input: Parameters<typeof g.library.fileByHand>[0]) => g.library.fileByHand(input));

  const [step, setStep] = useState<Step>('file');
  const [chosen, setChosen] = useState<ByHandFile | null>(null);
  const [sourceId, setSourceId] = useState<string>(preselectedSourceId ?? '');
  const [otherName, setOtherName] = useState('');
  const [licence, setLicence] = useState('');
  const [account, setAccount] = useState('');
  const [kind, setKind] = useState<'material' | 'asset'>('material');
  const [filed, setFiled] = useState<HoldingItem | null>(null);

  const choose = (f: ByHandFile) => {
    setChosen(f);
    setKind(f.kind === 'asset' ? 'asset' : 'material');
  };

  const restart = () => {
    setStep('file');
    setChosen(null);
    setOtherName('');
    setLicence('');
    setAccount('');
    setFiled(null);
    file.clearError();
  };

  const sourceMissing = sourceId === '' || (sourceId === OTHER && !otherName.trim());
  const reason = sourceMissing ? 'Say where it came from first.' : !licence.trim() ? 'Write the licence it came with first.' : null;

  const submit = async () => {
    if (!chosen) return;
    const item = await file.run({
      fileName: chosen.fileName,
      sourceId: sourceId === OTHER ? null : sourceId,
      otherSourceName: sourceId === OTHER ? otherName : null,
      licence,
      account: account.trim() || null,
      kind,
    });
    if (item) {
      setFiled(item);
      setStep('done');
      toast.show(`${item.fileName} is in the Holding Folder, being checked.`, 'ok');
    }
  };

  const footer =
    step === 'file' ? (
      <>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="primary" disabledReason={chosen ? null : 'Choose a file first.'} onClick={() => setStep('source')}>
          Next
        </Button>
      </>
    ) : step === 'source' ? (
      <>
        <Button variant="ghost" onClick={() => setStep('file')}>
          Back
        </Button>
        <Button variant="primary" pending={file.pending} disabledReason={reason} onClick={() => void submit()}>
          File into the Holding Folder
        </Button>
      </>
    ) : (
      <>
        <Button variant="ghost" onClick={restart}>
          File another
        </Button>
        <Button variant="primary" onClick={onClose}>
          Done
        </Button>
      </>
    );

  return (
    <Sheet open onClose={onClose} title="File a download by hand" label="Library" side="right" width={600} dataSheet="file-by-hand" footer={footer}>
      <div className="filing">
        <Steps label="Filing steps" steps={STEPS} current={step} />

        {step === 'file' && (
          <section className="filing__section" aria-label="Choose the file">
            <p className="filing__line">{SAMPLE_FILES_LINE}</p>
            <QueryBoundary query={files} label="Loading the downloads" skeleton={<Skeleton lines={5} />}>
              {(rows) =>
                rows.length === 0 ? (
                  <EmptyState
                    size="sm"
                    icon={FileDown}
                    title="No downloads to file"
                    text="Files you download yourself appear here. Choose one and say where it came from."
                  />
                ) : (
                  <ul className="filing-files" role="radiogroup" aria-label="Downloaded files">
                    {rows.map((f) => {
                      const selected = chosen?.fileName === f.fileName;
                      return (
                        <li key={f.fileName}>
                          <button
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            className={['filing-file', selected ? 'is-selected' : ''].filter(Boolean).join(' ')}
                            onClick={() => choose(f)}
                          >
                            <span className="filing-file__name">{f.fileName}</span>
                            <span className="filing-file__meta">
                              {kindOfFile[f.kind]} · <span className="num">{formatBytes(f.sizeBytes)}</span>
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )
              }
            </QueryBoundary>
          </section>
        )}

        {step === 'source' && chosen && (
          <section className="filing__section" aria-label="Say where it came from">
            <p className="filing__file">{chosen.fileName}</p>
            <QueryBoundary query={sources} label="Loading the Sources" skeleton={<Skeleton lines={2} />}>
              {(list: Source[]) => (
                <Select
                  label="Where it came from"
                  value={sourceId}
                  onChange={setSourceId}
                  options={[
                    { value: '', label: 'Choose a Source', disabled: true },
                    ...list.map((s) => ({ value: s.id, label: `${s.name} · ${sourceClassLabels[s.sourceClass]}` })),
                    { value: OTHER, label: 'Another Source' },
                  ]}
                />
              )}
            </QueryBoundary>
            {sourceId === OTHER && <TextField label="Name of the Source" value={otherName} onChange={setOtherName} />}
            <TextField
              label="Licence"
              value={licence}
              onChange={setLicence}
              hint="As the Source states it, for example CC0 or Poliigon standard licence."
            />
            <TextField label="Account used" value={account} onChange={setAccount} hint="Leave empty if none was needed." />
            <SegmentedControl
              label="It is a"
              showLabel
              size="sm"
              options={[
                { value: 'material', label: 'Material' },
                { value: 'asset', label: 'Asset' },
              ]}
              value={kind}
              onChange={setKind}
            />
            <p className="filing__line">
              This becomes its Licence Note, dated today. Nothing reaches the Library until its checks pass and the note is complete.
            </p>
            {file.error && (
              <Notice tone="danger" title="The Guard refused it">
                {file.error.message}
              </Notice>
            )}
          </section>
        )}

        {step === 'done' && filed && (
          <section className="filing__section" aria-label="In the Holding Folder">
            <Notice tone="info" title={`${filed.fileName} is in the Holding Folder`}>
              It is checked there before anything reaches the Library. When every check has passed, file it into the Library from there.
            </Notice>
            <p>
              <Link className="text-link" to={`/library?view=holding&holding=${filed.id}`}>
                Open it in the Holding Folder
              </Link>
            </p>
          </section>
        )}
      </div>
    </Sheet>
  );
}
