// Fixed words for the Library's Sources, By Hand filing, the Holding item and linked folders (T10).
// The label maps come from `guard/labels.ts`.

import type { HoldingItem, LibraryFolder, SourceDetail } from '../../../guard/types';
import { folderStorageLabels, holdingOriginLabels as labelsHoldingOrigins, sourceFetchLabels } from '../../../guard/labels';

type DotTone = 'ok' | 'warning' | 'danger' | 'neutral' | 'accent' | 'busy';

export const holdingOriginLabels: Record<HoldingItem['origin'], string> = labelsHoldingOrigins;

/** How an item arrived, in one sentence. */
export function arrivalSentence(item: HoldingItem): string {
  switch (item.origin) {
    case 'by-itself':
      return `Sthyra OS searched ${item.sourceName}, an Open Source, and downloaded it by itself. It wrote the Licence Note itself.`;
    case 'one-at-a-time':
      return `Downloaded from ${item.sourceName} on the studio's account, one asset at a time, with the artist present.`;
    case 'by-hand':
      return `A person downloaded it from ${item.sourceName} and filed it by hand. The Licence Note is what they wrote.`;
    case 'pasted-link':
      return `Fetched from a link pasted for ${item.sourceName}.`;
  }
}

export const storageLabels: Record<LibraryFolder['storage'], string> = folderStorageLabels;

export const fetchesLabels: Record<SourceDetail['fetches'], string> = sourceFetchLabels;

export const folderStateDot: Record<LibraryFolder['state'], { tone: DotTone; label: string }> = {
  indexed: { tone: 'ok', label: 'Indexed' },
  indexing: { tone: 'busy', label: 'Indexing' },
  'drive-offline': { tone: 'warning', label: 'Drive offline' },
};

/** N8-w1. */
export const WRITTEN_ANSWER_SENTENCE =
  "Waiting for the vendor's written answer. Until it arrives this Source is By Hand: you download, Sthyra OS files.";

export const BY_HAND_SENTENCE = 'This Source has no official route for programs. You download; Sthyra OS files the download.';

export const CLASS_CHANGE_SENTENCE = 'A Source changes class only after its terms are read again.';

export const ARTIST_PRESENT = 'I am here, and this is the one asset I want';

export const ARTIST_PRESENT_FIRST = 'Tick the box first: you are here, and this is the one asset.';

export const FOLDERS_LINE = 'Sthyra OS links folders where they are. It never copies or moves them. The index stays on this workstation.';

export const OFFLINE_SENTENCE = 'Offline, not missing. Its items stay in the Library.';

export const NOTE_FIRST = 'Write the Licence Note first: where it came from and its licence.';

export const FAILED_DISCARD_ONLY = 'A check failed. It can only be discarded.';

export const SAMPLE_FILES_LINE = 'On sample data the downloads are a fixed list. The desktop app opens your own Downloads folder.';

/** Folders a person may link on sample data. The desktop app uses the system's folder picker. */
export const LINKABLE_PATHS: string[] = [
  '\\\\studio-nas\\library\\entourage',
  '\\\\studio-nas\\library\\hdri',
  'D:\\Sthyra\\Client references',
  'F:\\Scans\\Material scans 2026',
];

/** What each check looks at, shown under its name in the Holding item sheet. */
export const CHECK_PURPOSE: Record<string, string> = {
  'File type': 'Reads the file itself, not its name, and compares it with what it says it is.',
  'Virus scan': 'Scanned on this workstation before anything opens it.',
  'Opened with embedded scripts blocked': 'A scene is opened in a background 3ds Max with every embedded script blocked.',
  'Asset checks': 'Polygons, largest texture, scale, format, proxy and renderer fit.',
  'Maps and resolution': 'Which maps are present and how large they are.',
  'Texture size': 'How large the largest map is.',
  Format: 'The map format and colour space.',
  'Renderer fit': 'Whether the materials convert cleanly to V-Ray.',
  'Polygon count': 'Counted in a background 3ds Max.',
  Scale: 'The file’s units, converted to the studio’s millimetres.',
  'Proxy present': 'Whether a render proxy comes with it.',
};
