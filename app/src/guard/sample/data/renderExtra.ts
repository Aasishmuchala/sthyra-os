// What the render area adds to the seeded jobs: what each camera needs, the sizes a Project renders at, the attempts
// and V-Ray messages of the seeded jobs, the Rendering Role's settings advice, and Vantage.

import type { RenderJobDetail } from '../../types';

/** Sentence l1: licence counting waits on a vendor. */
export const LICENCE_NOTE = "Render licence counting waits for Chaos's written answer.";

/** Sentence v1: what the Vantage live link is, and what is unproven. */
export const VANTAGE_NOTE =
  'Live review only. Whether the live link can be started by script is unproven; the fallback is one click in 3ds Max.';

/** The sizes each Project renders at; the first is the size its last renders used, and the base for the estimates. */
export const RESOLUTIONS: Record<string, string[]> = {
  veranza: ['5120 × 2880', '6000 × 3375', '3840 × 2160'],
  alder: ['4096 × 2304', '5120 × 2880', '3840 × 2160'],
  birchfield: ['4096 × 2304', '5120 × 2880', '3840 × 2160'],
};
export const DEFAULT_RESOLUTIONS = ['5120 × 2880', '3840 × 2160'];

/** Memory one camera needs at the Project's base size, in GB, read from its last render. */
export const CAMERA_MEMORY: Record<string, Record<string, number>> = {
  veranza: { C01: 96, C02: 96, C03: 110, C04: 120, C05: 48, C06: 96, C07: 160, C08: 96, C09: 140, C10: 96 },
  alder: { C01: 72, C02: 72, C03: 72 },
  birchfield: { C01: 64, C02: 64, C03: 64 },
};
export const DEFAULT_MEMORY_GB = 96;

/** Render hours one camera takes at the Project's base size on one workstation. */
export const CAMERA_HOURS: Record<string, Record<string, number>> = {
  veranza: { C01: 2.5, C02: 2.5, C03: 3, C04: 3, C05: 0.5, C06: 2.5, C07: 3.5, C08: 2.5, C09: 3, C10: 2 },
  alder: { C01: 1.5, C02: 1.5, C03: 1.5 },
  birchfield: { C01: 1.5, C02: 1.5, C03: 1.5 },
};
export const DEFAULT_HOURS = 2.5;

/** The attempts of the seeded jobs that had more than one, or whose one attempt had a reason. */
export const SEEDED_ATTEMPTS: Record<string, RenderJobDetail['attemptLines']> = {
  'job-0439': [
    { n: 1, workstation: 'WS-02', outcome: 'failed', reason: 'Taken back by Dev at 12%. The job went back to the queue.' },
    { n: 2, workstation: 'WS-04', outcome: 'failed', reason: 'Out of memory at 37%. This camera needs about 160 GB; WS-04 has 128 GB.' },
  ],
};

/** V-Ray's messages for the seeded jobs, as read from its log. Minutes after the job was submitted, then the line. */
export const SEEDED_MESSAGES: Record<string, [number, string][]> = {
  'job-0439': [
    [2, 'Attempt 1 on WS-02: loading the frozen copy'],
    [9, 'Building the light cache'],
    [31, 'Stopped: WS-02 was taken back by its artist'],
    [34, 'Attempt 2 on WS-04: loading the frozen copy'],
    [41, 'Building the light cache: 100%'],
    [77, 'Rendering bucket 412 of 1110'],
    [77, 'error: Not enough memory to allocate 3.8 GB for the frame buffer'],
    [77, 'error: The render stopped at 37%'],
  ],
  'job-0441': [
    [2, 'Loading the frozen copy'],
    [8, 'Building the light cache: 100%'],
    [74, 'Rendering bucket 710 of 1110'],
  ],
  'job-0442': [
    [3, 'Loading the frozen copy'],
    [11, 'Building the light cache: 64%'],
  ],
  'job-0436': [
    [2, 'Loading the frozen copy'],
    [9, 'Building the light cache: 100%'],
    [148, 'Frame saved'],
    [148, 'Render finished in 2 h 26 min'],
  ],
  'job-0437': [
    [2, 'Loading the frozen copy'],
    [10, 'Building the light cache: 100%'],
    [152, 'Frame saved'],
    [152, 'Render finished in 2 h 30 min'],
  ],
  'job-0438': [
    [2, 'Loading the frozen copy'],
    [8, 'Building the light cache: 100%'],
    [141, 'warning: 3 textures were loaded at reduced size'],
    [143, 'Frame saved'],
    [143, 'Render finished in 2 h 21 min'],
  ],
};

/** The Rendering Role's settings advice for a Project's Attached Scene: one Change with every setting in it. */
export interface SettingsAdvice {
  why: string;
  items: { property: string; before: string; after: string }[];
}

export const SETTINGS_ADVICE: Record<string, SettingsAdvice> = {
  veranza: {
    why: 'From the V-Ray messages of the last ten renders: the light cache and the noise threshold are finer than these cameras need, and WS-04 ran out of memory on C07. These three settings cut render time by about a quarter and lower the memory need.',
    items: [
      { property: 'Light cache subdivisions', before: '3000', after: '2000' },
      { property: 'Noise threshold', before: '0.005', after: '0.01' },
      { property: 'Dynamic memory limit', before: '0 (no limit)', after: '96000 MB' },
    ],
  },
};

export const DEFAULT_ADVICE: SettingsAdvice = {
  why: 'From the V-Ray messages of the last renders: the noise threshold is finer than these cameras need.',
  items: [
    { property: 'Noise threshold', before: '0.005', after: '0.01' },
    { property: 'Max subdivisions', before: '24', after: '16' },
  ],
};

/** Vantage on this workstation. */
export const VANTAGE_VERSION = '3.5';
