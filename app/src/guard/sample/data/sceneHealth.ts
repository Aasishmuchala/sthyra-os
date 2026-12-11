// Scene health seeds (T5): the files each scene depends on, drawing revisions, and the fixed facts the checks read.

import type { DrawingRevision, SceneDependency } from '../../types';
import type { Clock } from './clock';
import { CAMERA_MEMORY, DEFAULT_RESOLUTIONS, RESOLUTIONS } from './renderExtra';

const MB = 1024 * 1024;
const VZ = 'P:\\Projects\\2026\\Trifecta Veranza';

/** A dependency with the material whose objects use it, so a finding can name those objects. */
export interface SeedDependency extends SceneDependency {
  material: string | null;
}

export function seedDependencies(): SeedDependency[] {
  const dep = (
    n: number,
    fileName: string,
    type: SceneDependency['type'],
    path: string,
    usedBy: number,
    sizeMb: number | null,
    material: string | null = null,
    state: SceneDependency['state'] = 'found',
    suggestedPath: string | null = null,
  ): SeedDependency => ({
    id: `dep-vz-${String(n).padStart(2, '0')}`,
    projectId: 'veranza',
    fileName,
    path,
    type,
    state,
    usedBy,
    sizeBytes: sizeMb === null ? null : Math.round(sizeMb * MB),
    suggestedPath,
    material,
  });

  return [
    dep(1, 'Terracotta_Ribbed_Red_diffuse.jpg', 'texture', `${VZ}\\Maps\\Facade\\Terracotta_Ribbed_Red_diffuse.jpg`, 4102, 24.6, 'Terracotta_Ribbed_Red'),
    dep(
      2,
      'Terracotta_Ribbed_Red_bump.png',
      'texture',
      'D:\\Downloads\\Terracotta_Ribbed_Red_bump.png',
      4102,
      null,
      'Terracotta_Ribbed_Red',
      'missing',
      `${VZ}\\Maps\\Facade\\Terracotta_Ribbed_Red_bump.png`,
    ),
    dep(
      3,
      'Bronze_Anodised_Dark_rough.jpg',
      'texture',
      'E:\\Temp\\Textures\\Bronze_Anodised_Dark_rough.jpg',
      123,
      null,
      'Bronze_Anodised_Dark',
      'missing',
      `${VZ}\\Maps\\Metal\\Bronze_Anodised_Dark_rough.jpg`,
    ),
    dep(4, 'Concrete_Board_Formed_diffuse.jpg', 'texture', `${VZ}\\Maps\\Concrete\\Concrete_Board_Formed_diffuse.jpg`, 54, 18.2, 'Concrete_Board_Formed'),
    dep(5, 'Concrete_Smooth_Grey_diffuse.jpg', 'texture', `${VZ}\\Maps\\Concrete\\Concrete_Smooth_Grey_diffuse.jpg`, 218, 16.9, 'Concrete_Smooth_Grey'),
    dep(6, 'Glass_Low_Iron_tint.png', 'texture', 'P:\\Library\\Materials\\Glass\\Glass_Low_Iron_tint.png', 168, 2.1, 'Glass_Low_Iron'),
    dep(7, 'Travertine_Veranza_01_diffuse.jpg', 'texture', 'P:\\Library\\Materials\\Stone\\Travertine_Veranza_01_diffuse.jpg', 6, 31.4),
    dep(
      8,
      'Veranza_Entourage_Trees.vrmesh',
      'proxy',
      'R:\\Entourage\\Trees\\Veranza_Entourage_Trees.vrmesh',
      46,
      null,
      null,
      'drive-offline',
      `${VZ}\\Proxies\\Veranza_Entourage_Trees.vrmesh`,
    ),
    dep(9, 'Veranza_Podium_Landscape_v06.max', 'linked-scene', `${VZ}\\Scenes\\Veranza_Podium_Landscape_v06.max`, 1, 1410),
    dep(10, 'Sky_Dusk_Clear_8K.hdr', 'hdri', 'P:\\Library\\HDRI\\Sky_Dusk_Clear_8K.hdr', 1, 96.3),
    dep(11, 'Sky_Overcast_Soft_8K.hdr', 'hdri', 'P:\\Library\\HDRI\\Sky_Overcast_Soft_8K.hdr', 1, 88.7),
    dep(12, 'Lobby_Cove_Linear.ies', 'ies', `${VZ}\\Lights\\Lobby_Cove_Linear.ies`, 12, 0.02),
    dep(13, 'Podium_Uplight_Narrow.ies', 'ies', `${VZ}\\Lights\\Podium_Uplight_Narrow.ies`, 24, 0.02),
    dep(14, 'Veranza_Site_Plan.dwg', 'other', `${VZ}\\References\\Veranza_Site_Plan.dwg`, 1, 6.8),
  ];
}

export function seedDrawings(c: Clock): DrawingRevision[] {
  return [
    {
      id: 'dwg-vz-201d',
      projectId: 'veranza',
      fileName: 'A-201_Rev_D.dwg',
      from: 'Kiran Rao, Studio Axis Architects',
      receivedAt: c.h(3),
      state: 'compared',
      differences: [
        { id: 'dd-vz-201d-1', objectName: 'Podium_Wall_East', locked: true, what: 'Moved', amountText: '300 mm east', state: 'open' },
        { id: 'dd-vz-201d-2', objectName: 'Canopy_Fascia_03', locked: false, what: 'Raised', amountText: '150 mm higher', state: 'open' },
        { id: 'dd-vz-201d-3', objectName: 'Retaining_Wall_South', locked: true, what: 'Lengthened', amountText: '1.2 m longer at the west end', state: 'open' },
        { id: 'dd-vz-201d-4', objectName: 'Balcony_Railing_L12', locked: false, what: 'Taller', amountText: '1,100 mm instead of 1,050 mm', state: 'open' },
      ],
    },
    {
      id: 'dwg-vz-105c',
      projectId: 'veranza',
      fileName: 'A-105_Rev_C.dwg',
      from: 'Kiran Rao, Studio Axis Architects',
      receivedAt: c.d(4),
      state: 'compared',
      differences: [
        { id: 'dd-vz-105c-1', objectName: 'Stair_Core_North', locked: true, what: 'Turned', amountText: '90 degrees, landing to the west', state: 'handled' },
        { id: 'dd-vz-105c-2', objectName: 'Site_Crane_Temp', locked: false, what: 'Removed from the drawing', amountText: 'Whole object', state: 'noted' },
      ],
    },
    {
      id: 'dwg-cd-110a',
      projectId: 'cedar',
      fileName: 'CR-110_Rev_A.dwg',
      from: 'Cedar Row Developments',
      receivedAt: c.d(1),
      state: 'waits-for-probe',
      differences: [],
    },
  ];
}

/** The output folder each Project's render settings point at before any fix. */
export const OUTPUT_FOLDERS: Record<string, { wrong: string; right: string } | undefined> = {
  veranza: { wrong: `${VZ}\\Renders\\v13`, right: `${VZ}\\Renders\\v14` },
};

/**
 * Workstation memory the heaviest camera needs at the Project's render size, in GB. The same figures the Render
 * tab plans with (CAMERA_MEMORY, at the first of RESOLUTIONS), so the check, the submit sheet and the Pool agree.
 */
export const MEMORY_ESTIMATES: Record<string, number> = Object.fromEntries(
  ['veranza', 'alder', 'birchfield'].map((id) => [id, Math.max(...Object.values(CAMERA_MEMORY[id]))]),
);

/** The size each Project's cameras render at: the size its last renders used. */
export const RENDER_SIZE = (projectId: string): string => (RESOLUTIONS[projectId] ?? DEFAULT_RESOLUTIONS)[0];

/** Objects that keep the names 3ds Max gave them, by Project (standard std-01). */
export const DEFAULT_NAMED: Record<string, string[]> = {
  veranza: ['Box012', 'Line045', 'Plane003', 'Cylinder007'],
  alder: ['Box003', 'Plane011'],
  birchfield: ['Line002'],
};
