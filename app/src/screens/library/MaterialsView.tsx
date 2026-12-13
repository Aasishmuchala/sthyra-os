import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { ImageUp, PackageSearch, X } from 'lucide-react';
import type { LibraryItem } from '../../guard/types';
import { sourceClassLabels } from '../../guard/labels';
import { Button, Checkbox, EmptyState, Picture, SearchField, SegmentedControl, Select, Tag } from '../../components';
import { LibraryItemSheet } from './LibraryItemSheet';
import { PictureSearchSheet } from './PictureSearchSheet';
import { alikeText } from './libraryText';
import type { PictureMatchState } from './LibraryScreen';

export interface ItemFilters {
  text: string;
  kind: 'all' | LibraryItem['kind'];
  sourceClass: string;
  unknownOnly: boolean;
}

const KIND_OPTIONS: { value: ItemFilters['kind']; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'material', label: 'Materials' },
  { value: 'asset', label: 'Assets' },
];

const CLASS_OPTIONS = [
  { value: '', label: 'Every Source class' },
  ...(['open', 'account', 'by-hand'] as const).map((c) => ({ value: c, label: sourceClassLabels[c] })),
];

interface MaterialsViewProps {
  filters: ItemFilters;
  onFilters: (filters: ItemFilters) => void;
  /** The current search result. */
  items: LibraryItem[];
  pictureMatch: PictureMatchState | null;
  onPictureMatch: (match: PictureMatchState | null) => void;
}

/** The grid of materials and assets, with search, filters and search by picture. */
export function MaterialsView({ filters, onFilters, items, pictureMatch, onPictureMatch }: MaterialsViewProps) {
  const [params, setParams] = useSearchParams();
  const pictureSheet = params.get('picture') === '1';
  const openId = params.get('item');

  // With a picture search, the grid shows its matches (still narrowed by the filters), most alike first.
  const shown = useMemo(() => {
    if (!pictureMatch) return items.map((item) => ({ item, similarity: null as number | null }));
    const ids = new Set(items.map((i) => i.id));
    return pictureMatch.matches.filter((m) => ids.has(m.item.id)).map((m) => ({ item: m.item, similarity: m.similarity as number | null }));
  }, [items, pictureMatch]);

  const openName = openId ? (items.find((i) => i.id === openId)?.name ?? null) : null;

  const setParam = (key: 'item' | 'picture', value: string | null) => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  };
  const openItem = (id: string | null) => setParam('item', id);
  const setPictureSheet = (open: boolean) => setParam('picture', open ? '1' : null);

  const set = <K extends keyof ItemFilters>(key: K, value: ItemFilters[K]) => onFilters({ ...filters, [key]: value });

  return (
    <div className="library-items">
      <div className="library-toolbar">
        <SearchField className="library-toolbar__search" label="Search the Library" value={filters.text} onChange={(v) => set('text', v)} />
        <SegmentedControl label="Kind" options={KIND_OPTIONS} value={filters.kind} onChange={(v) => set('kind', v)} />
        <Select
          className="library-toolbar__class"
          label="Source class"
          hideLabel
          value={filters.sourceClass}
          onChange={(v) => set('sourceClass', v)}
          options={CLASS_OPTIONS}
        />
        <Checkbox label="Source unknown only" checked={filters.unknownOnly} onChange={(v) => set('unknownOnly', v)} />
        <Button className="library-toolbar__picture" icon={ImageUp} onClick={() => setPictureSheet(true)}>
          Search by picture
        </Button>
      </div>

      <div className="library-result-line">
        {pictureMatch && (
          <span className="library-chip">
            <span>Looks like: {pictureMatch.label}</span>
            <button
              type="button"
              className="library-chip__remove"
              aria-label={`Remove Looks like: ${pictureMatch.label}`}
              title="Remove"
              onClick={() => onPictureMatch(null)}
            >
              <X size={13} strokeWidth={2} aria-hidden />
            </button>
          </span>
        )}
        <span className="library-result-line__count num" data-testid="library-count">
          {shown.length === 1 ? '1 item' : `${shown.length} items`}
        </span>
      </div>

      {shown.length === 0 ? (
        <EmptyState
          icon={PackageSearch}
          size="sm"
          title="Nothing in the Library matches"
          text={pictureMatch ? 'Remove the picture search or loosen the filters.' : 'Try fewer words, or clear the filters.'}
        />
      ) : (
        <ul className="library-grid" aria-label="Materials and assets">
          {shown.map(({ item, similarity }) => (
            <li key={item.id}>
              <LibraryCard item={item} similarity={similarity} incomplete={item.incomplete?.length ? item.incomplete : null} onOpen={() => openItem(item.id)} />
            </li>
          ))}
        </ul>
      )}

      {openId && <LibraryItemSheet itemId={openId} name={openName} onClose={() => openItem(null)} />}
      <PictureSearchSheet
        open={pictureSheet}
        onClose={() => setPictureSheet(false)}
        onResult={(match) => {
          onPictureMatch(match);
          setPictureSheet(false);
        }}
      />
    </div>
  );
}

interface LibraryCardProps {
  item: LibraryItem;
  similarity: number | null;
  /** What is incomplete, or null when nothing is. */
  incomplete: string[] | null;
  onOpen: () => void;
}

function LibraryCard({ item, similarity, incomplete, onOpen }: LibraryCardProps) {
  const note = item.licenceNote;
  return (
    <article className="library-card" data-item={item.id} data-kind={item.kind}>
      <div className="library-card__media">
        <Picture media={item.media} ratio="1/1" swatch={item.swatch} placeholderLabel={item.media || item.swatch ? item.name : 'No preview'} />
        {similarity !== null && <span className="library-card__alike num">{alikeText(similarity)}</span>}
      </div>
      <div className="library-card__body">
        <h3 className="library-card__name">
          <button type="button" className="library-card__open" onClick={onOpen}>
            {item.name}
          </button>
        </h3>
        <p className="library-card__category">{item.category}</p>
        <div className="library-card__licence">
          {note ? (
            <span className="library-card__note" title={`${note.source} · ${note.licence}`}>
              {note.source} · {note.licence}
            </span>
          ) : (
            <Tag tone="warning">source unknown</Tag>
          )}
          {item.generated && <Tag className="library-card__generated">Generated Asset</Tag>}
          {incomplete && (
            <Tag className="library-card__incomplete" title={incomplete.join('. ')}>
              incomplete
            </Tag>
          )}
        </div>
      </div>
    </article>
  );
}
