// Pieces shared by the picture card and the picture sheet.

import { Check, Send, Stamp } from 'lucide-react';
import type { Picture as PictureRecord } from '../../../guard/types';
import { useGuardAction } from '../../../guard/react';
import { Button, Picture, Tag, When, useToast } from '../../../components';
import { CONCEPT_REASON, SENT_TOAST } from './pictureText';

const VEIL_LINE = Array.from({ length: 8 }, () => 'Concept · not for delivery').join('     ');

/**
 * A render, or for a Concept the picture under a repeated diagonal veil and the corner watermark,
 * so a Concept cannot be mistaken for a deliverable at any size.
 */
export function PictureFrame({ picture, ratio = '3/2' }: { picture: PictureRecord; ratio?: '3/2' | '16/9' | 'auto' }) {
  const isConcept = picture.label === 'concept';
  return (
    <div className={['picture-frame', isConcept ? 'picture-frame--concept' : ''].filter(Boolean).join(' ')}>
      <Picture media={picture.media} ratio={ratio} watermark={isConcept ? 'Concept' : undefined} placeholderLabel={picture.media?.alt ?? picture.title} />
      {isConcept && (
        <div className="concept-veil" aria-hidden data-testid="concept-veil">
          <div className="concept-veil__field">
            {Array.from({ length: 9 }, (_, i) => (
              <span key={i} className="concept-veil__line">
                {VEIL_LINE}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function WatermarkedTag() {
  return (
    <Tag icon={Stamp} className="watermarked-tag">
      Watermarked
    </Tag>
  );
}

/** "Send to client", "Sent <when>", or for a Concept the disabled button and its reason. */
export function SendAction({ picture, size = 'sm' }: { picture: PictureRecord; size?: 'sm' | 'md' }) {
  const toast = useToast();
  const send = useGuardAction((g, id: string) => g.pictures.sendToClient(id));

  if (picture.sentToClientAt) {
    return (
      <span className="picture-sent">
        <Check size={14} strokeWidth={2} aria-hidden />
        <span>
          Sent <When iso={picture.sentToClientAt} />
        </span>
      </span>
    );
  }

  if (picture.label === 'concept' || !picture.canSendToClient) {
    return (
      <Button size={size} icon={Send} disabledReason={picture.cannotSendReason ?? CONCEPT_REASON} className="picture-send">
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
      onClick={async () => {
        const result = await send.run(picture.id);
        if (result) toast.show(SENT_TOAST, 'ok');
        else toast.show('The picture could not be marked as sent.', 'danger');
      }}
    >
      Send to client
    </Button>
  );
}
