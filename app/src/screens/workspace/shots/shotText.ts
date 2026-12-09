// Words and figures shown for a shot: its status, its client notes and its cost ledger.

import type { Shot } from '../../../guard/types';
import { shotStatusLabels } from '../../../guard/labels';
import { formatCount, formatUsd, plural } from '../../../lib/format';

export type ShotStatus = Shot['status'];

/** The status words come from guard/labels.ts. */
export const statusText: Record<ShotStatus, string> = shotStatusLabels;

export const statusTone = {
  draft: 'neutral',
  sent: 'accent',
  approved: 'ok',
} as const satisfies Record<ShotStatus, 'neutral' | 'accent' | 'ok'>;

export const statusOrder: ShotStatus[] = ['draft', 'sent', 'approved'];

export function openNoteCount(shot: Shot): number {
  return shot.notes.filter((n) => n.state === 'open').length;
}

/** "2 open client notes", "1 open client note", "No open client notes". */
export function openNotesText(count: number): string {
  return count === 0 ? 'No open client notes' : plural(count, 'open client note');
}

/** 6.5 → "6.5 h". */
export function hoursText(hours: number): string {
  return `${formatCount(hours)} h`;
}

/** 1 → "1 round". */
export function roundsText(rounds: number): string {
  return plural(rounds, 'round');
}

/** "$4.20 · 6.5 h · 3 rounds". */
export function ledgerText(shot: Shot): string {
  return `${formatUsd(shot.aiSpendCents)} · ${hoursText(shot.renderHours)} · ${roundsText(shot.revisionRounds)}`;
}

export function conflictText(conflict: NonNullable<Shot['notes'][number]['conflict']>): string {
  return conflict.with === 'locked-set'
    ? `Conflicts with the Locked Set: ${conflict.text}`
    : `Conflicts with a Standing Rule: ${conflict.text}`;
}
