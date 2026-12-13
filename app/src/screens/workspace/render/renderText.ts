// The Render tab's fixed words: job and Pool states, and the sentences the submit sheet, the job sheet, settings
// advice and Vantage use.

import type { PoolWorkstation, RenderJob } from '../../../guard/types';

export const JOB_STATE: Record<RenderJob['state'], { tone: 'neutral' | 'busy' | 'ok' | 'danger'; label: string }> = {
  queued: { tone: 'neutral', label: 'Queued' },
  rendering: { tone: 'busy', label: 'Rendering' },
  done: { tone: 'ok', label: 'Done' },
  failed: { tone: 'danger', label: 'Failed' },
  cancelled: { tone: 'neutral', label: 'Cancelled' },
};

export const POOL_STATE: Record<PoolWorkstation['state'], { tone: 'ok' | 'busy' | 'warning' | 'neutral'; label: string }> = {
  free: { tone: 'ok', label: 'Free' },
  rendering: { tone: 'busy', label: 'Rendering' },
  'taken-back': { tone: 'warning', label: 'Taken back by its artist' },
  offline: { tone: 'neutral', label: 'Offline' },
};

export const NOT_CONNECTED = 'Render manager: not connected. This queue is sample data.';

export const SUBMIT_STEPS = [
  { id: 'cameras', label: 'Cameras' },
  { id: 'check', label: 'Check' },
  { id: 'sent', label: 'Sent' },
];

export const PRE_RENDER_NOT_PASSED = 'The pre-render check has not passed';
export const PRE_RENDER_REASON = 'The pre-render check has not passed.';
export const NO_CAMERA_REASON = 'Tick at least one camera.';
export const NO_MACHINE_REASON = 'No workstation in the Pool has enough free memory for this render.';
export const FROZEN_COPY = 'Renders from a frozen copy of the scene';
export const OWN_FOLDER = 'Each job writes into a new folder of its own';

export const WHEN_LINES = {
  now: 'Starts as soon as a workstation that qualifies is free.',
  tonight: 'Waits in the queue until tonight, when the Pool’s artists are away.',
};

export const ADVICE_LINE = 'Advice arrives as a Change you approve.';
export const ADVICE_ASK = 'Ask the Rendering Role for settings advice';
export const VANTAGE_OPEN = 'Open Vantage for live review';

/** Extra sizes offered beside the ones this Project has rendered at. */
export const EXTRA_RESOLUTIONS = ['3840 × 2160', '6000 × 3375', '7680 × 4320'];

export function pixelsOf(resolution: string): number {
  const m = /(\d+)\s*[×xX]\s*(\d+)/.exec(resolution);
  return m ? Number(m[1]) * Number(m[2]) : 0;
}

export function hoursText(hours: number): string {
  return hours === 1 ? '1 render hour' : `${hours} render hours`;
}

export const chatChangeHref = (projectId: string, changeId: string) => `/projects/${projectId}/chat?change=${changeId}`;
export const preRenderHref = (projectId: string) => `/projects/${projectId}/scene?check=pre-render`;
