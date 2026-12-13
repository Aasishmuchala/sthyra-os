// The sample proposals (T4): what MaxGaffer, MaxDirector, the Landscape Role and the Modelling Role offer for
// Veranza, as options a person chooses between, and the terrace job that several Roles share.

import type { Level, MediaRef, ProposalKind, RoleId } from '../../types';
import { media } from './clock';

/** One option as the data holds it. `lights` (a lighting option) or `adds` (an Add) say what choosing it does. */
export interface OptionTemplate {
  id: string;
  name: string;
  summary: string;
  media: MediaRef | null;
  level: Level;
  rows: { label: string; value: string }[];
  costCents: number;
  /** A lighting option: the lights it alters, by name. Every one of them is also a row. */
  lights?: string[];
  /** An Add: the new objects, on a layer whose name starts `Sthyra_`. */
  adds?: { name: string; kind: 'geometry' | 'light' | 'camera' | 'helper' }[];
}

export interface ProposalTemplate {
  requestId: string;
  group: string;
  label: string;
  kind: ProposalKind;
  title: string;
  role: RoleId;
  extensionName: string | null;
  camera: string | null;
  reference: MediaRef | null;
  gate: string | null;
  /** The reply's text, above the proposal card. */
  text: string;
  /** Where an Add's objects go. */
  layer: string | null;
  options: OptionTemplate[];
}

/** N8-g1. */
export const PLANTING_GATE =
  'Forest Pack has no official scripting reference. Until a one-day test on the workstation passes, planting is placed as proxies.';

/** N8-g2. */
export const COMPONENT_GATE = 'Simple repeating components only. Reshaping the building by instruction is not offered.';

/** N8-r1. */
export const REVIEW_SENTENCE = 'Advice only. It never blocks a render and never changes the scene.';

const table = (values: [string, string][]) => values.map(([label, value]) => ({ label, value }));

export const PROPOSAL_TEMPLATES: ProposalTemplate[] = [
  {
    requestId: 'veranza-light-c03',
    group: 'Lighting',
    label: 'Match the light in this reference for camera C03',
    kind: 'lighting-match',
    title: 'Match the reference light for C03',
    role: 'lighting',
    extensionName: 'MaxGaffer',
    camera: 'C03',
    reference: media('r03.jpg', 'Reference: the podium entrance at dusk'),
    gate: null,
    text: 'MaxGaffer read the reference and offers three ways to light C03. Nothing changes until you choose one, and a lighting option is a Change that waits for your approval.',
    layer: null,
    options: [
      {
        id: 'opt-a',
        name: 'Warm dusk',
        summary: 'A low sun from the west and warm washes on the podium, closest to the reference.',
        media: media('r04.jpg', 'Option: warm dusk'),
        level: 'change',
        rows: table([
          ['Sun_Main', 'Lowered to 6 degrees, 3,400 K'],
          ['Light_Facade_Wash_01', 'Re-aimed at the podium, 2,900 K'],
          ['Light_Facade_Wash_02', 'Re-aimed at the podium, 2,900 K'],
          ['Light_Lobby_Cove_01', 'Brighter by a third'],
        ]),
        lights: ['Sun_Main', 'Light_Facade_Wash_01', 'Light_Facade_Wash_02', 'Light_Lobby_Cove_01'],
        costCents: 0,
      },
      {
        id: 'opt-b',
        name: 'Blue hour',
        summary: 'The sun below the horizon; the lobby and the uplights carry the picture.',
        media: media('r05.jpg', 'Option: blue hour'),
        level: 'change',
        rows: table([
          ['Sun_Main', 'Below the horizon, 8,000 K sky'],
          ['Light_Podium_Uplight_01', 'Brighter, 3,000 K'],
          ['Light_Podium_Uplight_02', 'Brighter, 3,000 K'],
        ]),
        lights: ['Sun_Main', 'Light_Podium_Uplight_01', 'Light_Podium_Uplight_02'],
        costCents: 0,
      },
      {
        id: 'opt-c',
        name: 'Overcast',
        summary: 'Soft, even daylight with no hard shadows on the facade.',
        media: media('r06.jpg', 'Option: overcast'),
        level: 'change',
        rows: table([
          ['Sun_Main', 'Diffused, 6,500 K'],
          ['Light_Facade_Wash_01', 'Off'],
        ]),
        lights: ['Sun_Main', 'Light_Facade_Wash_01'],
        costCents: 0,
      },
    ],
  },
  {
    requestId: 'veranza-cameras-court',
    group: 'Cameras',
    label: 'Propose three cameras for the arrival court',
    kind: 'camera',
    title: 'Three cameras for the arrival court',
    role: 'visualisation',
    extensionName: 'MaxDirector',
    camera: null,
    reference: null,
    gate: null,
    text: 'MaxDirector placed three candidate cameras on the arrival court. Choosing one adds that camera on a Sthyra layer; nothing that exists is moved.',
    layer: 'Sthyra_Cameras',
    options: [
      {
        id: 'opt-a',
        name: 'Eye level from the drop-off',
        summary: 'Standing height, 24 mm, the entrance and the canopy in one frame.',
        media: media('r07.jpg', 'Camera option: eye level from the drop-off'),
        level: 'add',
        rows: table([
          ['Adds', 'Sthyra_Cam_Court_A'],
          ['Height', '1,650 mm'],
          ['Lens', '24 mm'],
        ]),
        adds: [{ name: 'Sthyra_Cam_Court_A', kind: 'camera' }],
        costCents: 0,
      },
      {
        id: 'opt-b',
        name: 'Low corner',
        summary: 'From the south corner, low, the tower rising over the court.',
        media: media('r08.jpg', 'Camera option: low corner'),
        level: 'add',
        rows: table([
          ['Adds', 'Sthyra_Cam_Court_B'],
          ['Height', '900 mm'],
          ['Lens', '18 mm'],
        ]),
        adds: [{ name: 'Sthyra_Cam_Court_B', kind: 'camera' }],
        costCents: 0,
      },
      {
        id: 'opt-c',
        name: 'First-floor balcony',
        summary: 'Looking down on the court from the first-floor terrace.',
        media: media('r09.jpg', 'Camera option: first-floor balcony'),
        level: 'add',
        rows: table([
          ['Adds', 'Sthyra_Cam_Court_C'],
          ['Height', '5,200 mm'],
          ['Lens', '28 mm'],
        ]),
        adds: [{ name: 'Sthyra_Cam_Court_C', kind: 'camera' }],
        costCents: 0,
      },
    ],
  },
  {
    requestId: 'veranza-planting-podium',
    group: 'Landscape',
    label: 'Plant the podium garden like this reference',
    kind: 'planting',
    title: 'Planting for the podium garden',
    role: 'landscape',
    extensionName: null,
    camera: null,
    reference: media('r10.jpg', 'Reference: a planted podium garden'),
    gate: PLANTING_GATE,
    text: 'Two planting schemes from the Library, matched to the reference. Choosing one adds proxies on a Sthyra layer.',
    layer: 'Sthyra_Planting',
    options: [
      {
        id: 'opt-a',
        name: 'Olive grove',
        summary: 'Six mature olive trees in a loose grid, low grasses under them.',
        media: media('r10.jpg', 'Planting option: olive grove'),
        level: 'add',
        rows: table([
          ['Olive tree, mature', '6 proxies'],
          ['Grass, feather reed', '2 proxies, in drifts'],
        ]),
        adds: [
          ...Array.from({ length: 6 }, (_, i) => ({ name: `Sthyra_Olive_Proxy_0${i + 1}`, kind: 'geometry' as const })),
          { name: 'Sthyra_Grass_Drift_01', kind: 'geometry' },
          { name: 'Sthyra_Grass_Drift_02', kind: 'geometry' },
        ],
        costCents: 0,
      },
      {
        id: 'opt-b',
        name: 'Shade garden',
        summary: 'Four multi-stem trees and ferns, denser along the north wall.',
        media: media('r11.jpg', 'Planting option: shade garden'),
        level: 'add',
        rows: table([
          ['Multi-stem tree', '4 proxies'],
          ['Fern bed', '1 proxy'],
        ]),
        adds: [
          ...Array.from({ length: 4 }, (_, i) => ({ name: `Sthyra_Multistem_Proxy_0${i + 1}`, kind: 'geometry' as const })),
          { name: 'Sthyra_Fern_Bed_01', kind: 'geometry' },
        ],
        costCents: 0,
      },
    ],
  },
  {
    requestId: 'veranza-component-louvres',
    group: 'Modelling',
    label: 'Add a louvre screen to the plant room',
    kind: 'component',
    title: 'A louvre screen for the plant room',
    role: 'modelling',
    extensionName: null,
    camera: null,
    reference: null,
    gate: COMPONENT_GATE,
    text: 'Two louvre screens sized to the plant room opening. Choosing one adds it as new objects on a Sthyra layer.',
    layer: 'Sthyra_Components',
    options: [
      {
        id: 'opt-a',
        name: 'Vertical fins',
        summary: '24 aluminium fins at 150 mm centres, full height of the opening.',
        media: null,
        level: 'add',
        rows: table([
          ['Adds', 'Sthyra_Louvre_Screen_A'],
          ['Fins', '24 at 150 mm'],
          ['Material', 'Aluminium_Powder_Bronze'],
        ]),
        adds: [{ name: 'Sthyra_Louvre_Screen_A', kind: 'geometry' }],
        costCents: 0,
      },
      {
        id: 'opt-b',
        name: 'Horizontal blades',
        summary: '18 blades at 200 mm, tilted 30 degrees to hide the plant from the street.',
        media: null,
        level: 'add',
        rows: table([
          ['Adds', 'Sthyra_Louvre_Screen_B'],
          ['Blades', '18 at 200 mm, 30 degrees'],
          ['Material', 'Aluminium_Powder_Bronze'],
        ]),
        adds: [{ name: 'Sthyra_Louvre_Screen_B', kind: 'geometry' }],
        costCents: 0,
      },
    ],
  },
];

/** The proposal seeded on Veranza, so its sheet has a fixed address. */
export const SEEDED_PROPOSAL_ID = 'prop-veranza-c03';

/** The terrace job: three Roles, then the Creative Director's review. */
export const TERRACE = {
  requestId: 'veranza-terrace-roles',
  group: 'Several Roles',
  label: 'Dress the terrace and have it reviewed',
  summary: 'Dress the level 5 terrace, light it, and have the Creative Director review it.',
  text: 'The Coordinator handed this to three Roles. The Asset and Lighting Roles added to the terrace; the Creative Director reviewed the result before it reached you.',
  steps: [
    {
      text: 'Place planters and loungers on the terrace from the Library',
      role: 'asset' as RoleId,
      level: 'add' as Level,
      action: 'asset.merge',
      layer: 'Sthyra_Assets',
      adds: [
        { name: 'Sthyra_Planter_Terrace_01', kind: 'geometry' as const },
        { name: 'Sthyra_Planter_Terrace_02', kind: 'geometry' as const },
        { name: 'Sthyra_Lounger_Terrace_01', kind: 'geometry' as const },
        { name: 'Sthyra_Lounger_Terrace_02', kind: 'geometry' as const },
      ],
    },
    {
      text: 'Add warm string lights over the terrace',
      role: 'lighting' as RoleId,
      level: 'add' as Level,
      action: 'light.create',
      layer: 'Sthyra_Lights',
      adds: [
        { name: 'Sthyra_Light_Terrace_String_01', kind: 'light' as const },
        { name: 'Sthyra_Light_Terrace_String_02', kind: 'light' as const },
      ],
    },
    {
      text: 'Review the terrace against the references and the Standing Rules',
      role: 'creative-director' as RoleId,
      level: 'look' as Level,
      action: 'scene.summary',
      layer: null,
      adds: [],
    },
  ],
  review: {
    title: 'The level 5 terrace',
    rows: [
      { label: 'Against', value: '2 references, 4 Standing Rules' },
      { label: 'Composition', value: 'The loungers block the view to the canopy from C05.' },
      { label: 'Light', value: 'The string lights read warmer than the lobby; within the Standing Rule on colour.' },
      { label: 'Materials', value: 'Planters match the podium concrete.' },
    ],
  },
};
