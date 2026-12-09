import type { Picture as PictureRecord } from '../../../guard/types';
import { outputLabels } from '../../../guard/labels';
import { KeyValue, Notice, OutputLabelTag, SectionLabel, Sheet } from '../../../components';
import { PictureFrame, SendAction, WatermarkedTag } from './PictureParts';
import { SECTION_SENTENCES, madeNoteRows } from './pictureText';

/** One picture large, with the full note of how it was made. */
export function PictureSheet({ picture, onClose }: { picture: PictureRecord; onClose: () => void }) {
  return (
    <Sheet
      open
      onClose={onClose}
      title={picture.title}
      label={outputLabels[picture.label]}
      side="right"
      width={760}
      dataSheet="picture"
      footer={<SendAction picture={picture} size="md" />}
    >
      <div className="picture-sheet">
        <div className="picture-sheet__media">
          <PictureFrame picture={picture} />
        </div>
        <div className="picture-sheet__tags">
          <OutputLabelTag label={picture.label} />
          {picture.watermarked && <WatermarkedTag />}
          {picture.camera && <span className="picture-card__camera">Camera {picture.camera}</span>}
        </div>
        <p className="picture-sheet__sentence">{SECTION_SENTENCES[picture.label]}</p>
        {picture.preservationFlag && <Notice tone="warning">{picture.preservationFlag}</Notice>}
        <section className="picture-sheet__note" aria-label="How it was made">
          <SectionLabel as="h3">How it was made</SectionLabel>
          <KeyValue rows={madeNoteRows(picture, true)} />
        </section>
      </div>
    </Sheet>
  );
}
