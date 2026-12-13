// One clip large, with the note of how it was made; and the send-to-client action shared with the clip card.

import { Check, Send } from 'lucide-react';
import type { Clip } from '../../../guard/types';
import { archivedReason, outputLabels } from '../../../guard/labels';
import { useProject } from '../../../shell/WorkspaceLayout';
import { useGuardAction, type GuardQuery } from '../../../guard/react';
import { Button, KeyValue, OutputLabelTag, QueryBoundary, SectionLabel, Sheet, Skeleton, When, useToast } from '../../../components';
import { VeiledFrame, WatermarkedTag } from '../pictures/PictureParts';
import { CONCEPT_REASON, SECTION_SENTENCES, madeNoteRows } from '../pictures/pictureText';
import { CLIP_SENT_TOAST, clipLength } from './filmText';

/** "Send to client", "Sent <when>", or for a Concept clip the disabled button and its reason. */
export function ClipSendAction({ clip, size = 'sm' }: { clip: Clip; size?: 'sm' | 'md' }) {
  const toast = useToast();
  const send = useGuardAction((g, id: string) => g.film.sendClipToClient(id));
  const project = useProject();

  if (clip.sentToClientAt) {
    return (
      <span className="picture-sent">
        <Check size={14} strokeWidth={2} aria-hidden />
        <span>
          Sent <When iso={clip.sentToClientAt} />
        </span>
      </span>
    );
  }
  if (clip.label === 'concept' || !clip.canSendToClient) {
    return (
      <Button size={size} icon={Send} disabledReason={clip.cannotSendReason ?? CONCEPT_REASON} className="picture-send">
        Send to client
      </Button>
    );
  }
  return (
    <Button
      size={size}
      icon={Send}
      pending={send.pending}
      className="picture-send"
      disabledReason={archivedReason(project)}
      onClick={async () => {
        const result = await send.run(clip.id);
        if (result) toast.show(CLIP_SENT_TOAST, 'ok');
        else toast.show('The clip could not be marked as sent.', 'danger');
      }}
    >
      Send to client
    </Button>
  );
}

/**
 * Opened from the address at once, so it does not wait on the clips to appear: until they answer it holds a
 * skeleton, and if they fail, the Guard's message. One Sheet throughout, so it slides in once.
 */
export function ClipSheet({ clip, clips, onClose }: { clip: Clip | null; clips: GuardQuery<Clip[]>; onClose: () => void }) {
  return (
    <Sheet
      open
      onClose={onClose}
      title={clip ? clip.title : 'Clip'}
      label={clip ? `${outputLabels[clip.label]} clip` : undefined}
      side="right"
      width={760}
      dataSheet="clip"
      footer={clip ? <ClipSendAction clip={clip} size="md" /> : undefined}
    >
      {clip ? (
        <ClipDetail clip={clip} />
      ) : (
        <QueryBoundary query={clips} label="Loading the clip" skeleton={<Skeleton height={300} />}>
          {() => null}
        </QueryBoundary>
      )}
    </Sheet>
  );
}

function ClipDetail({ clip }: { clip: Clip }) {
  const facts = [
    { label: 'Length', value: <span className="num">{clipLength(clip.seconds)}</span> },
    { label: 'Camera', value: clip.camera ?? <span className="tone-muted">None</span> },
    ...(clip.filedFrom ? [{ label: 'Filed from', value: clip.filedFrom }] : []),
  ];
  return (
    <div className="picture-sheet">
      <div className="picture-sheet__media">
        <VeiledFrame media={clip.poster} concept={clip.label === 'concept'} ratio="16/9" placeholderLabel={clip.poster?.alt ?? clip.title} />
      </div>
      <div className="picture-sheet__tags">
        <OutputLabelTag label={clip.label} />
        {clip.watermarked && <WatermarkedTag />}
      </div>
      <p className="picture-sheet__sentence">{SECTION_SENTENCES[clip.label]}</p>
      <KeyValue rows={facts} />
      <section className="picture-sheet__note" aria-label="How it was made">
        <SectionLabel as="h3">How it was made</SectionLabel>
        <KeyValue rows={madeNoteRows(clip, true)} />
      </section>
    </div>
  );
}
