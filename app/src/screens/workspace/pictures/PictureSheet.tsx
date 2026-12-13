import { useState } from 'react';
import { PenTool } from 'lucide-react';
import type { Picture as PictureRecord } from '../../../guard/types';
import { archivedReason, outputLabels } from '../../../guard/labels';
import { useGuardAction, useGuardQuery } from '../../../guard/react';
import { Button, CompareFrame, ConfirmDialog, KeyValue, Notice, OutputLabelTag, SectionLabel, Sheet, useToast } from '../../../components';
import { PictureFrame, SendAction, WatermarkedTag } from './PictureParts';
import { KEEP_AS_CONCEPT_BODY, SECTION_SENTENCES, madeNoteRows } from './pictureText';
import { useProject } from '../../../shell/WorkspaceLayout';

/** One picture large, with the full note of how it was made, and its source render beside it when known. */
export function PictureSheet({ picture, onClose }: { picture: PictureRecord; onClose: () => void }) {
  const project = useProject();
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const relabel = useGuardAction((g, id: string) => g.pictures.relabelAsConcept(id));
  // The source render, matched by its file name. Optional: without it the sheet still shows the picture.
  const sources = useGuardQuery((g) => g.pictures.sources(picture.projectId), [picture.projectId], ['pictures']);
  const source = picture.madeNote.sourceRender
    ? (sources.data?.find((s) => s.kind === 'render' && s.fileName === picture.madeNote.sourceRender) ?? null)
    : null;
  const offerConcept = picture.label === 'finish' && picture.preservationFlag !== null;

  const keepAsConcept = async () => {
    const result = await relabel.run(picture.id);
    setConfirming(false);
    if (result) toast.show('Kept as a Concept. It is watermarked and stays in the studio.', 'ok');
  };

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
        {picture.preservationFlag && (
          <Notice
            tone="warning"
            actions={
              offerConcept ? (
                <Button size="sm" icon={PenTool} disabledReason={archivedReason(project)} onClick={() => setConfirming(true)}>
                  Keep as a Concept instead
                </Button>
              ) : undefined
            }
          >
            {picture.preservationFlag}
          </Notice>
        )}
        {relabel.error && <Notice tone="danger">{relabel.error.message}</Notice>}
        {source && (
          <section className="picture-sheet__compare" aria-label="Against its source render">
            <SectionLabel as="h3">Against its source render</SectionLabel>
            <p className="picture-sheet__compare-line">
              Left of the divider: the source render, {source.fileName}. Right: this {outputLabels[picture.label]}.
            </p>
            <CompareFrame before={source.media} after={picture.media} labels={['Source render', outputLabels[picture.label]]} subject={null} />
          </section>
        )}
        <section className="picture-sheet__note" aria-label="How it was made">
          <SectionLabel as="h3">How it was made</SectionLabel>
          <KeyValue rows={madeNoteRows(picture, true)} />
        </section>
      </div>
      <ConfirmDialog
        open={confirming}
        title="Keep as a Concept instead?"
        body={KEEP_AS_CONCEPT_BODY}
        confirmLabel="Keep as a Concept"
        pending={relabel.pending}
        onConfirm={keepAsConcept}
        onCancel={() => setConfirming(false)}
      />
    </Sheet>
  );
}
