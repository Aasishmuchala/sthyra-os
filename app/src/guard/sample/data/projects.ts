import type { FolderScan, MaxStatus, Project, SampleFolder } from '../../types';
import type { State } from '../store';
import { media, type Clock } from './clock';

const MAX = '3ds Max 2026';
const VRAY = 'V-Ray 7';

export function seedProjects(c: Clock): Project[] {
  return [
    {
      id: 'veranza',
      name: 'Trifecta Veranza',
      setting: 'cloud-allowed',
      folder: 'P:\\Projects\\2026\\Trifecta Veranza',
      attachedScene: {
        fileName: 'Veranza_Tower_A_v14.max',
        path: 'P:\\Projects\\2026\\Trifecta Veranza\\Scenes\\Veranza_Tower_A_v14.max',
        maxVersion: MAX,
        renderer: VRAY,
      },
      objectCount: 4812,
      lockedSetCount: 312,
      capCents: 10000,
      spendCents: 3840,
      lastActivityAt: c.min(12),
      lastActivityText: 'Assign Travertine_Veranza_01 is waiting for a decision',
      cover: media('r01.jpg', 'Trifecta Veranza: two towers by the water, day'),
    },
    {
      id: 'alder',
      name: 'Alder Court',
      setting: 'cloud-allowed',
      folder: 'P:\\Projects\\2026\\Alder Court',
      attachedScene: {
        fileName: 'Alder_Court_Block_B_v07.max',
        path: 'P:\\Projects\\2026\\Alder Court\\Scenes\\Alder_Court_Block_B_v07.max',
        maxVersion: MAX,
        renderer: VRAY,
      },
      objectCount: 2946,
      lockedSetCount: 188,
      capCents: 10000,
      spendCents: 8215,
      lastActivityAt: c.h(2),
      lastActivityText: 'Oak soffit applied, waiting for Keep or Reverse',
      cover: media('r07.jpg', 'Alder Court: a villa with a pool, day'),
    },
    {
      id: 'birchfield',
      name: 'Birchfield House',
      setting: 'nda',
      folder: 'P:\\Projects\\2026\\Birchfield House',
      attachedScene: {
        fileName: 'Birchfield_House_v22.max',
        path: 'P:\\Projects\\2026\\Birchfield House\\Scenes\\Birchfield_House_v22.max',
        maxVersion: MAX,
        renderer: VRAY,
      },
      objectCount: 1570,
      lockedSetCount: 96,
      capCents: 6000,
      spendCents: 1190,
      lastActivityAt: c.d(1),
      lastActivityText: 'Camera C02 sent to the client',
      cover: media('r10.jpg', 'Birchfield House: a clubhouse in a landscape, day'),
    },
    {
      id: 'cedar',
      name: 'Cedar Row',
      setting: 'cloud-allowed',
      folder: 'P:\\Projects\\2026\\Cedar Row',
      attachedScene: null,
      objectCount: null,
      lockedSetCount: 0,
      capCents: 10000,
      spendCents: 0,
      lastActivityAt: c.d(3),
      lastActivityText: 'Project created from the studio folder',
      cover: null,
    },
  ];
}

/** What each Project spent this month, per service. The lines add up to the Project's spend. */
export function seedSpendLines(): State['spendLines'] {
  return {
    veranza: [
      { label: 'Claude, for the Roles', cents: 1205 },
      { label: 'Higgsfield', cents: 2635 },
    ],
    alder: [
      { label: 'Claude, for the Roles', cents: 2140 },
      { label: 'Higgsfield', cents: 6075 },
    ],
    birchfield: [{ label: 'Claude, for the Roles', cents: 1190 }],
    cedar: [],
  };
}

export function seedMaxStatus(projects: Project[]): Record<string, MaxStatus> {
  const scene = (id: string) => projects.find((p) => p.id === id)?.attachedScene ?? null;
  return {
    veranza: {
      projectId: 'veranza',
      connection: 'connected',
      attachedScene: scene('veranza'),
      selection: {
        count: 3,
        names: ['Facade_Cladding_West_T1', 'Facade_Cladding_West_T2', 'Facade_Cladding_West_Return'],
      },
      busyText: null,
    },
    alder: {
      projectId: 'alder',
      connection: 'busy',
      attachedScene: scene('alder'),
      selection: { count: 2, names: ['Courtyard_Soffit_A', 'Courtyard_Soffit_B'] },
      busyText: 'Rendering camera C02. Requests wait until Max is free.',
    },
    birchfield: {
      projectId: 'birchfield',
      connection: 'connected',
      attachedScene: scene('birchfield'),
      selection: { count: 2, names: ['Clubhouse_Roof_Shingles', 'Terrace_Deck'] },
      busyText: null,
    },
    cedar: {
      projectId: 'cedar',
      connection: 'not-connected',
      attachedScene: null,
      selection: { count: 0, names: [] },
      busyText: null,
    },
  };
}

export function seedOpenScenes(): State['openScenes'] {
  return [
    {
      fileName: 'Cedar_Row_Massing_v02.max',
      path: 'P:\\Projects\\2026\\Cedar Row\\Scenes\\Cedar_Row_Massing_v02.max',
      objectCount: 640,
      maxVersion: MAX,
      renderer: VRAY,
    },
  ];
}

export function seedSampleFolders(): SampleFolder[] {
  return [
    { path: 'P:\\Projects\\2026\\Elm Yard', label: 'Elm Yard' },
    { path: 'P:\\Projects\\2025\\Harbour Lofts', label: 'Harbour Lofts' },
    { path: 'P:\\Projects\\2026\\Juniper Terraces', label: 'Juniper Terraces' },
  ];
}

export function seedFolderScans(): Record<string, FolderScan> {
  return {
    'P:\\Projects\\2026\\Elm Yard': {
      folder: 'P:\\Projects\\2026\\Elm Yard',
      suggestedName: 'Elm Yard',
      scenes: ['Elm_Yard_Masterplan_v03.max', 'Elm_Yard_Block_A_v05.max'],
      references: ['Elm_Yard_Site_Plan.dwg', 'Elm_Yard_Elevations.pdf', 'Brick_Sample_Photo.jpg'],
      outputs: ['C01_Aerial_Day.jpg', 'C02_Street_Dusk.jpg'],
      proposedLockedSet: { count: 214, examples: ['Block_A_Slab_L01', 'Block_A_Core', 'Podium_Retaining_Wall'] },
      unknownSourceAssets: 37,
    },
    'P:\\Projects\\2025\\Harbour Lofts': {
      folder: 'P:\\Projects\\2025\\Harbour Lofts',
      suggestedName: 'Harbour Lofts',
      scenes: ['Harbour_Lofts_v11.max', 'Harbour_Lofts_Interiors_v04.max', 'Harbour_Lofts_v10.max'],
      references: ['Harbour_Lofts_Sections.pdf', 'Quay_Edge_Photo.jpg'],
      outputs: ['C01_Quay_Day.jpg', 'C02_Quay_Night.jpg', 'C03_Loft_Interior.jpg', 'C01_Quay_Day.exr'],
      proposedLockedSet: { count: 268, examples: ['Warehouse_Shell_North', 'Steel_Frame_Grid', 'Quay_Wall'] },
      unknownSourceAssets: 52,
    },
    'P:\\Projects\\2026\\Juniper Terraces': {
      folder: 'P:\\Projects\\2026\\Juniper Terraces',
      suggestedName: 'Juniper Terraces',
      scenes: [],
      references: ['Juniper_Terraces_Brief.pdf', 'Juniper_Site_Survey.dwg'],
      outputs: [],
      proposedLockedSet: null,
      unknownSourceAssets: 0,
    },
  };
}
