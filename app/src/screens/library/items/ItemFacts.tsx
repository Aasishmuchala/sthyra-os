import { TriangleAlert } from 'lucide-react';
import type { LibraryItemDetail } from '../../../guard/types';
import { EmptyState, SectionLabel } from '../../../components';
import { NOTHING_MISSING } from './itemsText';

/** A material's maps or an asset's facts, then what is incomplete, in words. */
export function ItemFacts({ item }: { item: LibraryItemDetail }) {
  const material = item.kind === 'material';
  const rows = material
    ? item.maps.map((m) => ({ key: m.name, label: m.name, value: m.present ? m.resolution : 'Absent', warn: !m.present }))
    : item.facts.map((f) => ({ key: f.label, label: f.label, value: f.value, warn: f.flag === 'warning' }));

  return (
    <section className="item-section" aria-label={material ? 'Maps' : 'Asset checks'}>
      <SectionLabel as="h3">{material ? 'Maps and resolution' : 'Asset checks'}</SectionLabel>
      {rows.length === 0 ? (
        <EmptyState
          size="sm"
          title={material ? 'No maps recorded yet' : 'No checks recorded yet'}
          text="They are written when a file passes through the Holding Folder."
        />
      ) : (
        <dl className="item-facts">
          {rows.map((row) => (
            <div className="item-facts__row" key={row.key} data-warn={row.warn || undefined}>
              <dt className="item-facts__label">{row.label}</dt>
              <dd className="item-facts__value">
                {row.warn && <TriangleAlert className="item-facts__warn" size={13} strokeWidth={2} aria-label="Warning" />}
                <span>{row.value}</span>
              </dd>
            </div>
          ))}
        </dl>
      )}
      <div className="item-incomplete" aria-label="What is incomplete">
        {item.incomplete.length === 0 ? (
          <p className="item-incomplete__none">{NOTHING_MISSING}</p>
        ) : (
          <>
            <p className="item-incomplete__title">Incomplete</p>
            <ul className="item-incomplete__list">
              {item.incomplete.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
