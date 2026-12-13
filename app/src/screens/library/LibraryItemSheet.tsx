import { useEffect, useRef } from 'react';
import type { LibraryItemDetail } from '../../guard/types';
import { useGuardQuery } from '../../guard/react';
import { KeyValue, Picture, QueryBoundary, SectionLabel, Sheet, Skeleton, Tag, When, useToast } from '../../components';
import { UNKNOWN_SOURCE_SENTENCE, kindText } from './libraryText';
import { GeneratedNotice } from './items/GeneratedNotice';
import { ItemFacts } from './items/ItemFacts';
import { LicenceNoteForm } from './items/LicenceNoteForm';
import { UseInScene } from './items/UseInScene';
import './items/LibraryItems.css';

interface LibraryItemSheetProps {
  itemId: string;
  /** The name from the grid, shown while the item loads. */
  name: string | null;
  onClose: () => void;
}

/**
 * One Library item: a larger picture, its maps or facts, what is incomplete, where it lives, its Licence Note,
 * and using it in a scene. An id the Guard does not know says so once and closes.
 */
export function LibraryItemSheet({ itemId, name, onClose }: LibraryItemSheetProps) {
  const toast = useToast();
  const query = useGuardQuery((g) => g.library.itemDetail(itemId), [itemId], ['library']);
  const item = query.data && query.data.id === itemId ? query.data : undefined;
  const unknown = query.state === 'error' && query.error?.code === 'not-found';

  const reported = useRef<string | null>(null);
  useEffect(() => {
    if (!unknown || reported.current === itemId) return;
    reported.current = itemId;
    toast.show('That item is not in the Library.', 'danger');
    onClose();
  }, [unknown, itemId, toast, onClose]);

  if (unknown) return null;

  const title = item?.name ?? name ?? 'Library item';
  return (
    <Sheet
      open
      onClose={onClose}
      title={title}
      label={item ? `${kindText[item.kind]} · ${item.category}` : 'Library item'}
      side="right"
      width={560}
      dataSheet="library-item"
    >
      <QueryBoundary query={{ ...query, data: item }} label="Loading the item" skeleton={<SheetSkeleton />}>
        {(detail) => <ItemBody item={detail} />}
      </QueryBoundary>
    </Sheet>
  );
}

function SheetSkeleton() {
  return (
    <div className="library-sheet">
      <Skeleton height={240} />
      <Skeleton lines={4} />
    </div>
  );
}

function ItemBody({ item }: { item: LibraryItemDetail }) {
  const note = item.licenceNote;
  return (
    <div className="library-sheet">
      <div className="library-sheet__media">
        <Picture
          media={item.media}
          ratio={item.media || item.swatch ? '4/3' : '16/9'}
          swatch={item.swatch}
          placeholderLabel={item.media || item.swatch ? item.name : 'No preview'}
        />
      </div>

      {item.generated && <GeneratedNotice item={item} />}

      <p className="library-sheet__detail">{item.detail}</p>

      {item.tags.length > 0 && (
        <ul className="library-sheet__tags" aria-label="Tags">
          {item.tags.map((tag) => (
            <li key={tag}>
              <Tag>{tag}</Tag>
            </li>
          ))}
        </ul>
      )}

      <UseInScene item={item} />

      <ItemFacts item={item} />

      <section className="library-sheet__section" aria-label="Licence Note">
        <SectionLabel as="h3">Licence Note</SectionLabel>
        {note ? (
          <KeyValue
            rows={[
              { label: 'Source', value: note.source },
              { label: 'Licence', value: note.licence },
              { label: 'Account', value: note.account ?? <span className="tone-muted">None needed</span> },
              { label: 'Date', value: <When iso={note.date} /> },
            ]}
          />
        ) : (
          <div className="library-sheet__unknown">
            <Tag tone="warning">source unknown</Tag>
            <p>{UNKNOWN_SOURCE_SENTENCE}</p>
            <LicenceNoteForm itemId={item.id} />
          </div>
        )}
      </section>

      <section className="library-sheet__section" aria-label="Where it lives">
        <SectionLabel as="h3">Where it lives</SectionLabel>
        <KeyValue
          rows={[
            { label: 'Folder', value: <span className="item-path">{item.folderPath}</span> },
            {
              label: 'Used in',
              value:
                item.usedIn.length === 0 ? <span className="tone-muted">Not used in any Project yet.</span> : item.usedIn.join(', '),
            },
          ]}
        />
      </section>
    </div>
  );
}
