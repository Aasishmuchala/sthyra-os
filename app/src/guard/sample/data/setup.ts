// Set-up (T13): the order of the first-run steps and the fixed facts About shows for this Seat.

import type { SetupStepId } from '../../types';

export const SETUP_STEPS: SetupStepId[] = ['seat', 'guard', 'max', 'key', 'folders', 'defaults'];

/** Only these steps may be left for later. */
export const SKIPPABLE_STEPS: SetupStepId[] = ['max', 'key', 'folders'];

/** The key the conversation needs. The `key` step follows it. */
export const CONVERSATION_KEY = 'key-anthropic';

export const ABOUT = {
  appVersion: '0.4.0',
  guardVersion: '0.4.0',
  bridge: 'Sample bridge for 3ds Max 2026.3',
  dataFolder: 'C:\\ProgramData\\Sthyra OS',
};
