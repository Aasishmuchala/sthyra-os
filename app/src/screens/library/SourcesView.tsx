import { FileDown, Globe } from 'lucide-react';
import type { Source } from '../../guard/types';
import { Button, DataTable, EmptyState, SourceClassTag, StatusDot, useSheetParams } from '../../components';
import { SOURCE_CLASS_SENTENCES, sourceStateTone } from './libraryText';
import { PasteLink } from './sources/PasteLink';
import { SourceSheet } from './sources/SourceSheet';
import { FilingSheet } from './sources/FilingSheet';
import './sources/LibrarySources.css';

const CLASSES = ['open', 'account', 'by-hand'] as const;

/** The outside places Library items come from, by Source class; a pasted link; filing a download by hand. */
export function SourcesView({ sources }: { sources: Source[] }) {
  const { params, set: update } = useSheetParams();
  const sourceId = params.get('source');
  const filing = params.get('file') === 'by-hand';

  return (
    <div className="library-sources">
      <div className="sources-intake">
        <PasteLink />
        <div className="sources-intake__by-hand">
          <Button icon={FileDown} onClick={() => update({ file: 'by-hand' })}>
            File a download by hand
          </Button>
          <p className="sources-intake__hint">For a By Hand Source, or any file you downloaded yourself.</p>
        </div>
      </div>

      <dl className="source-classes">
        {CLASSES.map((cls) => (
          <div key={cls} className="source-classes__row">
            <dt>
              <SourceClassTag sourceClass={cls} />
            </dt>
            <dd>{SOURCE_CLASS_SENTENCES[cls]}</dd>
          </div>
        ))}
      </dl>
      <DataTable
        caption="Sources"
        rowKey={(s) => s.id}
        rows={sources}
        onRowClick={(s) => update({ source: s.id })}
        selectedKey={sourceId}
        empty={<EmptyState size="sm" icon={Globe} title="No Sources yet" text="Sources appear here once their terms have been read and each is given a class." />}
        columns={[
          { key: 'name', header: 'Source', render: (s) => <span className="library-sources__name">{s.name}</span> },
          { key: 'class', header: 'Class', width: 140, render: (s) => <SourceClassTag sourceClass={s.sourceClass} /> },
          { key: 'state', header: 'State', width: 280, render: (s) => <StatusDot tone={sourceStateTone[s.state]} label={s.stateText} /> },
          { key: 'items', header: 'Items in the Library', width: 180, align: 'right', render: (s) => <span className="num">{s.itemCount}</span> },
        ]}
      />

      {sourceId && (
        <SourceSheet sourceId={sourceId} onClose={() => update({ source: null }, true)} onFileByHand={() => update({ file: 'by-hand' })} />
      )}
      {filing && <FilingSheet preselectedSourceId={sourceId} onClose={() => update({ file: null }, true)} />}
    </div>
  );
}
