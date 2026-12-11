import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { PackageSearch } from 'lucide-react';
import type { HoldingItem, SourceDetail, SourceResult } from '../../../guard/types';
import { useGuardAction, useGuardQuery } from '../../../guard/react';
import { formatBytes } from '../../../lib/format';
import {
  Button,
  Checkbox,
  EmptyState,
  KeyValue,
  Notice,
  QueryBoundary,
  SearchField,
  SectionLabel,
  Sheet,
  Skeleton,
  SourceClassTag,
  StatusDot,
  Tag,
  When,
  useToast,
  useUnknownId,
} from '../../../components';
import { kindText, sourceStateTone } from '../libraryText';
import {
  ARTIST_PRESENT,
  ARTIST_PRESENT_FIRST,
  BY_HAND_SENTENCE,
  CLASS_CHANGE_SENTENCE,
  WRITTEN_ANSWER_SENTENCE,
  fetchesLabels,
} from './sourcesText';

/** One Source: its class and why, its route, licence and account; search and download where a program may fetch. */
export function SourceSheet({ sourceId, onClose, onFileByHand }: { sourceId: string; onClose: () => void; onFileByHand: () => void }) {
  const query = useGuardQuery((g) => g.library.source(sourceId), [sourceId], ['library', 'hub']);
  const unknown = useUnknownId(sourceId, query, 'There is no such Source.', onClose);
  if (unknown) return null;
  const source = query.data?.id === sourceId ? query.data : undefined;

  return (
    <Sheet open onClose={onClose} title={source?.name ?? 'Source'} label="Source" side="right" width={600} dataSheet="source">
      <QueryBoundary query={{ ...query, data: source }} label="Loading the Source" skeleton={<Skeleton lines={6} />}>
        {(s) => <SourceBody source={s} onFileByHand={onFileByHand} />}
      </QueryBoundary>
    </Sheet>
  );
}

function SourceBody({ source, onFileByHand }: { source: SourceDetail; onFileByHand: () => void }) {
  const programsMayFetch = source.sourceClass !== 'by-hand' && source.state !== 'waiting-written-answer';
  return (
    <div className="source-sheet">
      <div className="source-sheet__class">
        <SourceClassTag sourceClass={source.sourceClass} />
        <StatusDot tone={sourceStateTone[source.state]} label={source.stateText} />
      </div>
      <p className="source-sheet__why">{source.whyThisClass}</p>

      <KeyValue
        rows={[
          { label: 'Official route', value: source.route },
          { label: 'Licence', value: source.licence },
          { label: 'Account', value: source.account ?? <span className="tone-muted">None needed</span> },
          {
            label: 'Terms last read',
            value: source.termsReadAt ? <When iso={source.termsReadAt} /> : <span className="tone-muted">Not read yet</span>,
          },
          { label: 'How files arrive', value: fetchesLabels[source.fetches] },
          { label: 'Addresses', value: <span className="source-sheet__hosts">{source.hosts.join(', ') || '—'}</span> },
        ]}
      />
      <p className="source-sheet__quiet">{CLASS_CHANGE_SENTENCE}</p>

      {programsMayFetch ? (
        source.state === 'signed-out' ? (
          <Notice tone="warning" title={`${source.name} is signed out`}>
            An Account Source is used only on the studio's own account. Sign in from the{' '}
            <Link className="text-link" to="/hub">
              Hub
            </Link>
            , then search here.
          </Notice>
        ) : (
          <SourceSearch source={source} />
        )
      ) : (
        <section className="source-sheet__section" aria-label="By hand">
          <SectionLabel as="h3">By hand</SectionLabel>
          <p>{source.state === 'waiting-written-answer' ? WRITTEN_ANSWER_SENTENCE : BY_HAND_SENTENCE}</p>
          <div>
            <Button variant="primary" size="sm" onClick={onFileByHand}>
              File a download by hand
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}

function SourceSearch({ source }: { source: SourceDetail }) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const [present, setPresent] = useState(false);
  const [arrived, setArrived] = useState<HoldingItem | null>(null);
  const results = useGuardQuery((g) => g.library.searchSource(source.id, text), [source.id, text], ['library']);
  const download = useGuardAction((g, id: string, artistPresent: boolean) => g.library.download(id, { artistPresent }));
  const isAccount = source.sourceClass === 'account';

  useEffect(() => {
    setChosen(null);
    setPresent(false);
  }, [text]);

  const onDownload = async (result: SourceResult) => {
    setArrived(null);
    const item = await download.run(result.id, present);
    if (item) {
      setArrived(item);
      setChosen(null);
      setPresent(false);
      toast.show(`${item.fileName} is in the Holding Folder, being checked.`, 'ok');
    }
  };

  return (
    <section className="source-sheet__section" aria-label={`Search ${source.name}`}>
      <SectionLabel as="h3">{isAccount ? 'Search, then one asset at a time' : 'Search and download'}</SectionLabel>
      <SearchField label={`Search ${source.name}`} value={text} onChange={setText} />
      {download.error && (
        <Notice tone="danger" title="The Guard refused it">
          {download.error.message}
        </Notice>
      )}
      {arrived && (
        <p className="source-sheet__arrived" aria-live="polite">
          {arrived.fileName} is in the Holding Folder. It is checked there before anything reaches the Library.{' '}
          <Link className="text-link" to={`/library?view=holding&holding=${arrived.id}`}>
            Open it in the Holding Folder
          </Link>
        </p>
      )}
      <QueryBoundary query={{ ...results, data: results.state === 'error' ? undefined : results.data }} label="Searching" skeleton={<Skeleton lines={4} />}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState
              size="sm"
              icon={PackageSearch}
              title={text.trim() ? `Nothing on ${source.name} matches “${text.trim()}”` : `${source.name} has nothing to show`}
              text="Try fewer or other words. On sample data only a few results are searchable."
            />
          ) : (
            <ul className="source-results" aria-label={`Results on ${source.name}`}>
              {rows.map((r) => {
                const isChosen = chosen === r.id;
                return (
                  <li key={r.id} className="source-result" data-result={r.id}>
                    <div className="source-result__main">
                      <span className="source-result__name">{r.name}</span>
                      <span className="source-result__meta">
                        {kindText[r.kind]} · {r.licence} · <span className="num">{formatBytes(r.sizeBytes)}</span>
                      </span>
                      <span className="source-result__detail">{r.detail}</span>
                    </div>
                    <div className="source-result__actions">
                      {r.inLibrary && <Tag tone="ok">In the Library</Tag>}
                      {isAccount && !isChosen ? (
                        <Button size="sm" onClick={() => setChosen(r.id)} aria-label={`Choose ${r.name}`}>
                          Choose
                        </Button>
                      ) : null}
                      {!isAccount && (
                        <Button
                          size="sm"
                          pending={download.pending}
                          onClick={() => void onDownload(r)}
                          aria-label={`Download ${r.name} to the Holding Folder`}
                        >
                          Download to the Holding Folder
                        </Button>
                      )}
                    </div>
                    {isAccount && isChosen && (
                      <div className="source-result__present">
                        <Checkbox label={ARTIST_PRESENT} checked={present} onChange={setPresent} />
                        <Button
                          variant="primary"
                          size="sm"
                          pending={download.pending}
                          disabledReason={present ? null : ARTIST_PRESENT_FIRST}
                          onClick={() => void onDownload(r)}
                          aria-label={`Download ${r.name} to the Holding Folder`}
                        >
                          Download to the Holding Folder
                        </Button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )
        }
      </QueryBoundary>
    </section>
  );
}
