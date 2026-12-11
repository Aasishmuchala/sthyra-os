import { useState } from 'react';
import { ImageOff, LoaderCircle } from 'lucide-react';
import type { SamplePicture } from '../../guard/types';
import { useGuardAction, useGuardQuery } from '../../guard/react';
import { EmptyState, Notice, Picture, QueryBoundary, SectionLabel, Sheet, Skeleton } from '../../components';
import type { PictureMatchState } from './LibraryScreen';
import { OwnPicture } from './items/OwnPicture';
import { PICTURE_SEARCH_LINE } from './items/itemsText';
import './items/LibraryItems.css';

interface PictureSearchSheetProps {
  open: boolean;
  onClose: () => void;
  onResult: (match: PictureMatchState) => void;
}

/** Search by picture, two ways in: one of the sample pictures, or a picture of one's own. */
export function PictureSearchSheet({ open, onClose, onResult }: PictureSearchSheetProps) {
  if (!open) return null;
  return <PictureSearchBody onClose={onClose} onResult={onResult} />;
}

function PictureSearchBody({ onClose, onResult }: Omit<PictureSearchSheetProps, 'open'>) {
  const samples = useGuardQuery((g) => g.library.samplePictures(), [], []);
  const search = useGuardAction((g, id: string) => g.library.searchByPicture(id));
  const [choosing, setChoosing] = useState<string | null>(null);

  const choose = async (picture: SamplePicture) => {
    setChoosing(picture.id);
    const matches = await search.run(picture.id);
    setChoosing(null);
    if (matches) onResult({ label: picture.label, matches });
  };

  return (
    <Sheet open onClose={onClose} title="Search by picture" side="center" width={720} dataSheet="search-by-picture">
      <div className="picture-search">
        <p className="picture-search__p1">{PICTURE_SEARCH_LINE}</p>

        <section className="picture-search__way" aria-label="A sample picture">
          <SectionLabel as="h3">A sample picture</SectionLabel>
          <p className="picture-search__line">Sample data: choose one of these pictures.</p>
          {search.error && <Notice tone="danger">{search.error.message}</Notice>}
          <QueryBoundary query={samples} label="Loading the sample pictures" skeleton={<Skeleton height={180} />}>
            {(pictures) =>
              pictures.length === 0 ? (
                <EmptyState size="sm" icon={ImageOff} title="No sample pictures" text="Use a picture of your own below." />
              ) : (
                <ul className="picture-search__choices">
                  {pictures.map((picture) => (
                    <li key={picture.id}>
                      <button
                        type="button"
                        className="picture-search__choice"
                        onClick={() => void choose(picture)}
                        disabled={choosing !== null}
                        aria-busy={choosing === picture.id || undefined}
                      >
                        <Picture media={picture.media} ratio="4/3" />
                        <span className="picture-search__label">
                          {picture.label}
                          {choosing === picture.id && <LoaderCircle className="spin" size={13} strokeWidth={2} aria-hidden />}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )
            }
          </QueryBoundary>
        </section>

        <section className="picture-search__way" aria-label="Your own picture">
          <SectionLabel as="h3">Your own picture</SectionLabel>
          <OwnPicture disabled={choosing !== null} onResult={(label, matches) => onResult({ label, matches })} />
        </section>
      </div>
    </Sheet>
  );
}
