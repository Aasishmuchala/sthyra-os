// The shots area's own sample data (T7): the six-line client notes and their reading,
// and what each finished render measures for set consistency.

import type { IntakeItem } from '../../types';

/** The sample notes, exactly as a client might paste them. */
export const SAMPLE_NOTES = [
  'C01: the travertine reads too yellow, please cool it slightly.',
  'C03 - can the podium wall move out about 300 mm so the entrance feels wider?',
  'Camera 4: add two more trees by the water.',
  'C07: the dusk sky is too purple.',
  'The balcony railings look thin everywhere.',
  'C02 night view: lights in the lobby are too dim.',
].join('\n');

export const SAMPLE_FROM = 'Trifecta design team';

/** The locked object the C03 line would move. The conflict is named only when it is locked in the Project. */
export const SAMPLE_CONFLICT_OBJECT = 'Podium_Wall_East';

export type SeededItem = Omit<IntakeItem, 'id' | 'state'>;

/** The reading of the sample notes, line by line. The conflict on the C03 line is added when the wall is locked. */
export const SAMPLE_READING: SeededItem[] = [
  {
    text: 'C01: the travertine reads too yellow, please cool it slightly.',
    camera: 'C01',
    workKind: 'material',
    conflict: null,
    proposedStep: 'Cool the travertine on the podium cladding slightly. Material Role, a Change for your approval.',
  },
  {
    text: 'C03 - can the podium wall move out about 300 mm so the entrance feels wider?',
    camera: 'C03',
    workKind: 'modelling',
    conflict: null,
    proposedStep: 'Move Podium_Wall_East 300 mm out. Modelling Role, a Change for your approval.',
  },
  {
    text: 'Camera 4: add two more trees by the water.',
    camera: 'C04',
    workKind: 'landscape',
    conflict: null,
    proposedStep: 'Plant two more trees along the water’s edge. Landscape Role, an Add.',
  },
  {
    text: 'C07: the dusk sky is too purple.',
    camera: 'C07',
    workKind: 'lighting',
    conflict: null,
    proposedStep: 'Shift the dusk sky toward blue. Lighting Role, a Change for your approval.',
  },
  {
    text: 'The balcony railings look thin everywhere.',
    camera: null,
    workKind: 'modelling',
    conflict: null,
    proposedStep: 'Thicken the balcony railing profile. Modelling Role, a Change for your approval.',
  },
  {
    text: 'C02 night view: lights in the lobby are too dim.',
    camera: 'C02',
    workKind: 'lighting',
    conflict: null,
    proposedStep: 'Raise the lobby lights. Lighting Role, a Change for your approval.',
  },
];

export const SAMPLE_CONFLICT_TEXT = `${SAMPLE_CONFLICT_OBJECT} is in the Locked Set. A person must unlock it in Rules before it can move.`;

/** What one finished render measures: mean exposure, white balance and contrast. */
export interface RenderMeasure {
  exposureEv: number;
  whiteBalanceK: number;
  contrast: number;
}

/** Keyed by Shot id. Veranza has three cameras out of line: C03 exposure, C05 contrast, C07 white balance. */
export const RENDER_MEASURES: Record<string, RenderMeasure> = {
  'shot-vz-c01': { exposureEv: 11.4, whiteBalanceK: 5400, contrast: 0.62 },
  'shot-vz-c02': { exposureEv: 11.1, whiteBalanceK: 5600, contrast: 0.6 },
  'shot-vz-c03': { exposureEv: 10.3, whiteBalanceK: 5500, contrast: 0.66 },
  'shot-vz-c04': { exposureEv: 11.2, whiteBalanceK: 5700, contrast: 0.58 },
  'shot-vz-c05': { exposureEv: 11.3, whiteBalanceK: 5500, contrast: 0.44 },
  'shot-vz-c06': { exposureEv: 11.5, whiteBalanceK: 5450, contrast: 0.63 },
  'shot-vz-c07': { exposureEv: 11.0, whiteBalanceK: 7350, contrast: 0.61 },
  'shot-vz-c08': { exposureEv: 11.2, whiteBalanceK: 5650, contrast: 0.64 },
  'shot-vz-c09': { exposureEv: 11.1, whiteBalanceK: 5600, contrast: 0.59 },
  'shot-vz-c10': { exposureEv: 11.3, whiteBalanceK: 5500, contrast: 0.61 },
  'shot-al-c01': { exposureEv: 11.6, whiteBalanceK: 5300, contrast: 0.57 },
  'shot-al-c02': { exposureEv: 11.4, whiteBalanceK: 5450, contrast: 0.6 },
  'shot-al-c03': { exposureEv: 11.5, whiteBalanceK: 5350, contrast: 0.59 },
  'shot-bf-c01': { exposureEv: 11.8, whiteBalanceK: 5600, contrast: 0.55 },
  'shot-bf-c02': { exposureEv: 11.7, whiteBalanceK: 5500, contrast: 0.57 },
  'shot-bf-c03': { exposureEv: 12.5, whiteBalanceK: 5650, contrast: 0.56 },
};

/** How far from the set's median a measure may sit before it is out of line. */
export const OUT_OF_LINE = { exposureEv: 0.5, whiteBalanceK: 500, contrast: 0.08 } as const;

/** Earlier versions of a render reuse the Project's own sample pictures, newest first after the latest. */
export const EARLIER_PICTURES: Record<string, string[]> = {
  veranza: ['r02.jpg', 'r04.jpg', 'r01.jpg', 'r03.jpg', 'r05.jpg'],
  alder: ['r08.jpg', 'r09.jpg', 'r07.jpg'],
  birchfield: ['r11.jpg', 'r10.jpg'],
};
