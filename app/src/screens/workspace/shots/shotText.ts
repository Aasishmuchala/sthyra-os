// Words and figures shown for a shot: its status, its client notes and its cost ledger,
// the client-notes intake, the render review and set consistency.

import type { ClientNote, IntakeWorkKind, ReviewTopic, Shot, ShotReview, ShotReviewNote } from '../../../guard/types';
import { intakeWorkKindLabels, reviewNoteWeightLabels, reviewTopicLabels, shotStatusLabels } from '../../../guard/labels';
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

// Client-notes intake

/** Fixed sentence n1. */
export const NOTES_SAMPLE_ONLY = 'On sample data only the sample notes are read in full.';
export const NOTES_READ_ONLY = 'Read as text. Nothing in the scene changes.';
export const NO_CAMERA_GROUP = 'No camera named';

export const workKindText: Record<IntakeWorkKind, string> = intakeWorkKindLabels;

/** What "Take to Chat" puts in the composer for one client note. */
export function draftFor(camera: string, note: ClientNote): string {
  return `Client note on ${camera}: “${note.text}”`;
}

// Render review

/** Fixed sentence r1. */
export const REVIEW_ADVICE_ONLY = 'Advice only. It never blocks a render and never changes the scene.';

/** The Guard's own reason for refusing a review on an NDA Project, shown on the disabled button. */
export const REVIEW_NDA_REASON = 'On an NDA Project pictures are withheld from the AI, so a render review cannot run.';

export const reviewTopicText: Record<ReviewTopic, string> = reviewTopicLabels;

export const reviewWeightText: Record<ShotReviewNote['weight'], string> = reviewNoteWeightLabels;

/** "6 references and 3 Standing Rules". */
export function againstText(against: ShotReview['against']): string {
  return `${plural(against.references.length, 'reference')} and ${plural(against.rules, 'Standing Rule')}`;
}

// Set consistency

export const CONSISTENCY_LINE = 'Measured on finished renders, on this workstation.';

const MINUS = '−';

/** A distance from the median with its sign: "+0.3", "−0.9", "0". */
export function signed(n: number, places: number): string {
  const rounded = Number(n.toFixed(places));
  if (rounded === 0) return '0';
  const text = formatCount(Number(Math.abs(rounded).toFixed(places)));
  return rounded > 0 ? `+${text}` : `${MINUS}${text}`;
}

export const evText = (ev: number) => `${ev.toFixed(1)} EV`;
export const kelvinText = (k: number) => `${formatCount(Math.round(k))} K`;
export const contrastText = (c: number) => c.toFixed(2);
