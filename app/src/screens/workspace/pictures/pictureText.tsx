// What each output label means, and the note of how a picture was made.

import type { ReactNode } from 'react';
import type { OutputLabel, Picture } from '../../../guard/types';
import { Money, When } from '../../../components';

export const SECTION_ORDER: OutputLabel[] = ['scene-edit', 'finish', 'concept'];

export const SECTION_SENTENCES: Record<OutputLabel, string> = {
  'scene-edit': 'A real change in the 3ds Max scene, rendered.',
  finish: 'AI applied on top of a real render. The architecture is kept.',
  concept: 'An AI-invented picture. Watermarked, and never delivered to a client.',
};

export const CONCEPT_REASON = 'A Concept can never be delivered to a client.';

export const NDA_SECTION_NOTICE =
  'Finish and Concept pictures are off on an NDA Project. They need an outside Connector, and no picture leaves the studio.';

export const SENT_TOAST = 'Marked as sent. This is sample data: nothing left the studio.';

/** The made-note rows. `full` adds the model as its own row (for the sheet). */
export function madeNoteRows(picture: Picture, full = false): { label: ReactNode; value: ReactNode }[] {
  const note = picture.madeNote;
  const rows: { label: ReactNode; value: ReactNode }[] = [
    { label: 'Source render', value: note.sourceRender ?? <span className="tone-muted">None. The picture is invented.</span> },
    { label: 'Service', value: !full && note.model ? `${note.service} · ${note.model}` : note.service },
  ];
  if (full && note.model) rows.push({ label: 'Model', value: note.model });
  rows.push({ label: 'Cost', value: <Money cents={note.costCents} /> });
  rows.push({ label: 'Date', value: <When iso={note.date} /> });
  if (note.instruction) rows.push({ label: 'Instruction', value: <span className="picture-instruction">{note.instruction}</span> });
  return rows;
}
