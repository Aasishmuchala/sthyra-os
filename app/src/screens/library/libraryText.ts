// Fixed words for the Library screen.

import type { HoldingCheck, HoldingItem, LibraryItem, Source, SourceClass } from '../../guard/types';
import { holdingCheckStateLabels, holdingStateLabels } from '../../guard/labels';

export type LibraryView = 'items' | 'sources' | 'holding' | 'folders';

export const VIEW_OPTIONS: { value: LibraryView; label: string }[] = [
  { value: 'items', label: 'Materials and assets' },
  { value: 'sources', label: 'Sources' },
  { value: 'holding', label: 'Holding Folder' },
  { value: 'folders', label: 'Folders' },
];

export const SOURCE_CLASS_SENTENCES: Record<SourceClass, string> = {
  open: 'Free licence and an official route. Sthyra OS may search and download by itself.',
  account: "The vendor's official route on the studio's account, one asset at a time with the artist present.",
  'by-hand': 'No official route. A person downloads; Sthyra OS files the download.',
};

export const HOLDING_LINE = 'Every file from outside waits here until it has been checked. Nothing reaches the Library without passing through.';

export const UNKNOWN_SOURCE_SENTENCE = "This item was in the studio's folders before Sthyra OS. Its source is unknown.";

export const CHECKS_FIRST = 'Every check must pass first.';

type DotTone = 'ok' | 'warning' | 'danger' | 'neutral' | 'accent' | 'busy';

export const sourceStateTone: Record<Source['state'], DotTone> = {
  ready: 'ok',
  'signed-in': 'ok',
  'signed-out': 'neutral',
  'waiting-written-answer': 'warning',
};

export const holdingStateDot: Record<HoldingItem['state'], { tone: DotTone; label: string }> = {
  checking: { tone: 'busy', label: holdingStateLabels.checking },
  passed: { tone: 'ok', label: holdingStateLabels.passed },
  failed: { tone: 'danger', label: holdingStateLabels.failed },
};

export const checkStateDot: Record<HoldingCheck['state'], { tone: DotTone; label: string }> = {
  passed: { tone: 'ok', label: holdingCheckStateLabels.passed },
  failed: { tone: 'danger', label: holdingCheckStateLabels.failed },
  running: { tone: 'busy', label: holdingCheckStateLabels.running },
  waiting: { tone: 'neutral', label: holdingCheckStateLabels.waiting },
  'not-needed': { tone: 'neutral', label: holdingCheckStateLabels['not-needed'] },
};

export const kindText: Record<LibraryItem['kind'], string> = {
  material: 'Material',
  asset: 'Asset',
};

/** "92% alike". */
export function alikeText(similarity: number): string {
  return `${Math.round(similarity * 100)}% alike`;
}
