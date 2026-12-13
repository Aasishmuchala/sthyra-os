// The fixed sentences of the Delivery tab. The words follow GLOSSARY.md.

import { plural } from '../../../lib/format';

export const DESK_SENTENCE = 'Deadlines and tasks as Sthyra Desk has them. Sthyra OS reads Desk and never writes to it.';
export const REVIEW_SENTENCE = 'Pictures handed to the client for review through Sthyra Desk, and what came back.';
export const PACK_SENTENCE = 'The finals, a Licence Note report for every Library item used, the scene files and the History, written to a new folder.';
export const ARCHIVE_SENTENCE = 'An archived Project keeps everything and accepts no work until it is brought back.';
export const ARCHIVE_LIBRARY_SENTENCE = 'Archiving never removes Library files.';
export const NEW_FOLDER_SENTENCE = 'A new folder every time. Nothing is overwritten.';
export const REVIEW_SAMPLE_LINE = 'Sent through Sthyra Desk. On sample data nothing leaves the studio.';
export const FINALS_LINE = 'Switch off what should stay out. A Concept is listed, off, and can never be switched in.';

export const acknowledgeLabel = (n: number) => `I know ${plural(n, 'item has', 'items have')} no Licence Note`;

export const buildBlockedReason = (n: number) =>
  `Tick the box in the Licence Note report first: ${plural(n, 'item has', 'items have')} no Licence Note.`;
