import { useId, useState, type FormEvent } from 'react';
import { ImageUp } from 'lucide-react';
import type { LibraryMatch } from '../../../guard/types';
import { useGuardAction } from '../../../guard/react';
import { Button, Notice } from '../../../components';
import { OWN_PICTURE_LINE } from './itemsText';

/** Search by a picture of one's own. On sample data only its file name reaches the Guard. */
export function OwnPicture({ disabled, onResult }: { disabled: boolean; onResult: (label: string, matches: LibraryMatch[]) => void }) {
  const inputId = useId();
  const [fileName, setFileName] = useState<string | null>(null);
  const search = useGuardAction((g, name: string) => g.library.searchByOwnPicture(name));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!fileName) return;
    const matches = await search.run(fileName);
    if (matches) onResult(fileName, matches);
  };

  return (
    <form className="own-picture" onSubmit={submit}>
      <div className="own-picture__row">
        <label className="own-picture__file" htmlFor={inputId}>
          <ImageUp size={16} strokeWidth={1.75} aria-hidden />
          <span className="own-picture__file-text">{fileName ?? 'Choose a picture'}</span>
          <input
            id={inputId}
            className="sr-only"
            type="file"
            accept="image/*"
            aria-label="Your own picture"
            onChange={(event) => setFileName(event.target.files?.[0]?.name ?? null)}
          />
        </label>
        <Button type="submit" variant="primary" pending={search.pending} disabled={disabled} disabledReason={fileName ? null : 'Choose a picture first.'}>
          Find alike items
        </Button>
      </div>
      <p className="own-picture__line">{OWN_PICTURE_LINE}</p>
      {search.error && <Notice tone="danger">{search.error.message}</Notice>}
    </form>
  );
}
