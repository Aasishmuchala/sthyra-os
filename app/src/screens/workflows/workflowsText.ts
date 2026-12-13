// Words and tones the Workflows screen and its sheets share.

import type { PlanStep, WorkflowRun } from '../../guard/types';
import type { TagProps } from '../../components';

export const RUN_TONES: Record<WorkflowRun['state'], TagProps['tone']> = {
  running: 'neutral',
  'waiting-approval': 'warning',
  'waiting-quote': 'warning',
  done: 'ok',
  stopped: 'neutral',
  failed: 'danger',
};

export const STEP_STATUS_TEXT: Record<PlanStep['status'], string> = {
  done: 'Done',
  running: 'Running',
  waiting: 'Waiting for you',
  pending: 'Not started',
  stopped: 'Stopped',
  reversed: 'Undone',
};

export const SCREEN_SENTENCE =
  'Saved lists of Typed Actions and Extension Commands. Every step still passes the Guard, and every Change step stops for your approval.';
export const EVERY_CHANGE_STOPS = 'Every Change step stops for your approval.';
export const NO_CANVAS = 'A Workflow is a list. There is no canvas.';
/** Honest about the sample: the drafting is fixed, whatever the sentence says. */
export const SAMPLE_DRAFT = 'On sample data every sentence drafts the same four steps.';
export const NAME_FIRST = 'Give it a name first.';
export const DRAFT_FIRST = 'Draft the steps first.';
export const SENTENCE_FIRST = 'Write one sentence first.';

export const UNKNOWN_WORKFLOW = 'That Workflow is not in the list.';
export const UNKNOWN_RUN = 'The Guard has no record of that run.';
