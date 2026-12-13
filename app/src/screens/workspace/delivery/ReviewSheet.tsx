// Send for review: the Project's pictures, each with a box. A Concept is shown and cannot be chosen, in the Guard's words.

import { useState } from 'react';
import { Images, Send } from 'lucide-react';
import type { Picture, Project } from '../../../guard/types';
import { useGuardAction, useGuardQuery } from '../../../guard/react';
import { plural } from '../../../lib/format';
import { Button, Checkbox, EmptyState, Notice, OutputLabelTag, QueryBoundary, Sheet, Skeleton, When, useToast } from '../../../components';
import { REVIEW_SAMPLE_LINE } from './deliveryText';

const CONCEPT_FALLBACK = 'A Concept can never be delivered to a client.';

export function ReviewSheet({ project, onClose }: { project: Project; onClose: () => void }) {
  const toast = useToast();
  const pictures = useGuardQuery((g) => g.pictures.list(project.id), [project.id], ['pictures']);
  const send = useGuardAction((g, ids: string[]) => g.delivery.sendForReview(project.id, ids));
  const [chosen, setChosen] = useState<string[]>([]);

  const toggle = (id: string, on: boolean) => setChosen((list) => (on ? [...list, id] : list.filter((x) => x !== id)));

  const submit = async () => {
    const handoff = await send.run(chosen);
    if (!handoff) return;
    toast.show(`Sent ${plural(handoff.pictureTitles.length, 'picture')} for client review. On sample data nothing left the studio.`, 'ok');
    onClose();
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title="Send for review"
      label={project.name}
      width={560}
      dataSheet="send-for-review"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            icon={Send}
            pending={send.pending}
            disabledReason={chosen.length === 0 ? 'Choose at least one picture.' : null}
            onClick={submit}
          >
            {chosen.length > 1 ? `Send ${chosen.length} pictures` : 'Send for review'}
          </Button>
        </>
      }
    >
      <div className="review-sheet">
        <p className="review-sheet__line">{REVIEW_SAMPLE_LINE}</p>
        <QueryBoundary query={pictures} label="Loading the pictures" skeleton={<Skeleton lines={6} />}>
          {(list) =>
            list.length === 0 ? (
              <EmptyState
                size="sm"
                icon={Images}
                title="No pictures yet"
                text="Scene Edits and Finishes made on this Project appear here, ready to send for review."
              />
            ) : (
              <ul className="review-sheet__list" aria-label="Pictures">
                {list.map((p) => (
                  <PictureRow key={p.id} picture={p} checked={chosen.includes(p.id)} onChange={(on) => toggle(p.id, on)} />
                ))}
              </ul>
            )
          }
        </QueryBoundary>
        {send.error && <Notice tone="danger">{send.error.message}</Notice>}
      </div>
    </Sheet>
  );
}

function PictureRow({ picture, checked, onChange }: { picture: Picture; checked: boolean; onChange: (on: boolean) => void }) {
  const concept = picture.label === 'concept';
  return (
    <li className={['review-pick', concept ? 'review-pick--concept' : ''].filter(Boolean).join(' ')} data-picture={picture.id}>
      <Checkbox
        label={picture.title}
        checked={concept ? false : checked}
        onChange={onChange}
        disabledReason={concept ? (picture.cannotSendReason ?? CONCEPT_FALLBACK) : null}
        description={
          !concept && picture.sentToClientAt ? (
            <>
              Last sent <When iso={picture.sentToClientAt} />
            </>
          ) : undefined
        }
      />
      <span className="review-pick__meta">
        {picture.camera && <span className="review-pick__camera">{picture.camera}</span>}
        <OutputLabelTag label={picture.label} />
      </span>
    </li>
  );
}
