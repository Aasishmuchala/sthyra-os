// The fixed sentences of Project settings and archive. The words follow GLOSSARY.md.

import { plural } from '../../lib/format';

export const TO_CLOUD_SENTENCE = 'Scene data, drawings and renders may be sent to outside AI services.';

/** What follows from making a Project NDA, with the number of waiting Quotes it declines. */
export function toNdaSentence(waitingQuotes: number): string {
  const quotes =
    waitingQuotes === 0
      ? 'No Quote is waiting, so none is declined.'
      : waitingQuotes === 1
        ? '1 waiting Quote is declined.'
        : `${plural(waitingQuotes, 'waiting Quote')} are declined.`;
  return `Pictures stop leaving the studio. ${quotes} Connectors that send pictures are refused.`;
}

export const UNLINK_SENTENCE = 'No file is removed.';
export const DUPLICATE_SENTENCE = 'Copies settings, Standing Rules and folder links. No file is copied.';
export const ARCHIVE_LIBRARY_SENTENCE = 'Archiving never removes Library files.';
export const OWN_FOLDER_REASON = "The Project's own folder stays linked.";
export const SAMPLE_FOLDERS_LINE = 'On sample data you choose from the studio\u2019s sample folders. Sthyra OS links a folder and never copies or moves files.';

/** Folders a person can link on sample data, since there is no folder picker yet. */
export const LINKABLE_FOLDERS: string[] = [
  'P:\\References\\Waterfront studies',
  '\\\\studio-nas\\library\\assets-2026',
  'D:\\Sthyra\\Library',
  'E:\\Archive\\Textures 2019',
];
