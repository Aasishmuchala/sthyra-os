import type { LibraryItem } from '../../guard/types';
import { KeyValue, Notice, Picture, SectionLabel, Sheet, Tag, When } from '../../components';
import { UNKNOWN_SOURCE_SENTENCE, kindText } from './libraryText';

/** One Library item: a larger picture, what it is, where it is used and its Licence Note. */
export function LibraryItemSheet({ item, onClose }: { item: LibraryItem; onClose: () => void }) {
  const note = item.licenceNote;
  return (
    <Sheet open onClose={onClose} title={item.name} label={`${kindText[item.kind]} · ${item.category}`} side="right" width={560} dataSheet="library-item">
      <div className="library-sheet">
        <div className="library-sheet__media">
          <Picture media={item.media} ratio={item.media || item.swatch ? '4/3' : '16/9'} swatch={item.swatch} placeholderLabel={item.media || item.swatch ? item.name : 'No preview'} />
        </div>

        {item.generated && (
          <Notice tone="info" title="Generated Asset">
            Made by an AI service. Allowed only as background filler until an artist promotes it.
          </Notice>
        )}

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

        <section className="library-sheet__section" aria-label="Used in">
          <SectionLabel as="h3">Used in</SectionLabel>
          {item.usedIn.length === 0 ? (
            <p className="tone-muted library-sheet__quiet">Not used in any Project yet.</p>
          ) : (
            <ul className="library-sheet__projects">
              {item.usedIn.map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
          )}
        </section>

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
            </div>
          )}
        </section>
      </div>
    </Sheet>
  );
}
