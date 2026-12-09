import type { Source } from '../../guard/types';
import { DataTable, SourceClassTag, StatusDot } from '../../components';
import { SOURCE_CLASS_SENTENCES, sourceStateTone } from './libraryText';

const CLASSES = ['open', 'account', 'by-hand'] as const;

/** The outside places Library items come from, by Source class. */
export function SourcesView({ sources }: { sources: Source[] }) {
  return (
    <div className="library-sources">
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
        columns={[
          { key: 'name', header: 'Source', render: (s) => <span className="library-sources__name">{s.name}</span> },
          { key: 'class', header: 'Class', width: 140, render: (s) => <SourceClassTag sourceClass={s.sourceClass} /> },
          { key: 'state', header: 'State', width: 280, render: (s) => <StatusDot tone={sourceStateTone[s.state]} label={s.stateText} /> },
          { key: 'items', header: 'Items in the Library', width: 180, align: 'right', render: (s) => <span className="num">{s.itemCount}</span> },
        ]}
      />
    </div>
  );
}
