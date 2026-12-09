import { useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import type { SamplePicture } from '../../guard/types';
import { useGuardAction, useGuardQuery } from '../../guard/react';
import { Notice, Picture, Sheet, Skeleton } from '../../components';
import type { PictureMatchState } from './LibraryScreen';

interface PictureSearchSheetProps {
  open: boolean;
  onClose: () => void;
  onResult: (match: PictureMatchState) => void;
}

/** Search by picture. On sample data the person chooses one of the sample pictures. */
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
        <p className="picture-search__line">Sample data: choose one of these pictures.</p>
        {search.error && <Notice tone="danger">{search.error.message}</Notice>}
        {!samples.data ? (
          <Skeleton height={180} />
        ) : (
          <ul className="picture-search__choices">
            {samples.data.map((picture) => (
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
        )}
      </div>
    </Sheet>
  );
}
