// Words and tones the Hub's lists and sheets share.

import type { Connector } from '../../guard/types';

export const CONNECTOR_TONE = {
  ready: 'ok',
  'signed-in': 'ok',
  'signed-out': 'neutral',
  'waiting-written-answer': 'warning',
  'not-connected': 'neutral',
} as const satisfies Record<Connector['state'], 'ok' | 'neutral' | 'warning'>;

export const CONNECTOR_TEXT: Record<Connector['state'], string> = {
  ready: 'Ready',
  'signed-in': 'Signed in',
  'signed-out': 'Signed out',
  'waiting-written-answer': 'Waiting for a written answer',
  'not-connected': 'Not connected',
};

/** A Connector that signs in with a key that is not stored: the Guard refuses to sign it in. */
export const KEY_NOT_STORED = 'No key is stored.';

export const MAX_NOT_RUNNING = '3ds Max is not running. This is what was detected last time.';

/** N8 w1. */
export const WRITTEN_ANSWER_SENTENCE =
  "Waiting for the vendor's written answer. Until it arrives this Source is By Hand: you download, Sthyra OS files.";
export const EMAIL_DRAFTED = 'The email is drafted and not yet sent.';

export function waitingSentence(n: number): string {
  return n === 1
    ? '1 Change is waiting on this Extension. It will be refused if it is switched off.'
    : `${n} Changes are waiting on this Extension. They will be refused if it is switched off.`;
}

export const HUB_DESCRIPTION = 'Extensions and Connectors are managed here. Max Plugins are detected.';

export const NOTHING_NEEDS_YOU = 'Nothing here needs you.';

/** "Needs you": a detected Max Plugin that does not meet what an Extension needs. */
export function maxPluginNeedSentence(note: string | null, name: string, version: string | null): string {
  const first = note ? (note.endsWith('.') ? note : `${note}.`) : `${name} does not meet what Extensions need.`;
  return version ? `${first} ${name} ${version} is installed.` : first;
}

export const lastRunFailedSentence = (name: string) => `${name}: the last run failed.`;
export const keyMissingSentence = (name: string) => `${name}: no key is stored.`;
export const signedOutSentence = (name: string) => `${name} is signed out.`;
export const waitingAnswerSentence = (name: string) => `${name} is waiting for the vendor's written answer. Until then it is By Hand.`;

export const NDA_YES = 'Works on NDA Projects';
export const NDA_NO = 'Not on NDA Projects';

export const STAYS_HERE = 'Stays on this workstation';
export const usesServices = (services: string[]) => `Uses ${services.join(', ')}`;

export const UNKNOWN_EXTENSION = 'That Extension is not in the Hub.';
export const UNKNOWN_CONNECTOR = 'That Connector is not in the Hub.';
