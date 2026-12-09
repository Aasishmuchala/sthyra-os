// The known objects of each sample scene. The rest of each scene is only a number.

import type { SceneObject, LockedSetMeta } from '../store';
import type { Clock } from './clock';

function obj(
  projectId: string,
  id: string,
  name: string,
  layer: string,
  material: string,
  locked: boolean,
  extra: Record<string, string> = {},
): SceneObject {
  return {
    id,
    projectId,
    name,
    layer,
    locked,
    props: { Material: material, Layer: layer, Position: '0, 0, 0', Rotation: '0, 0, 0', Scale: '100, 100, 100', ...extra },
  };
}

/** Material settings on the finish objects, for property.set. */
const FINISH = { 'Bump amount': '0.3', 'UV tiling': '1.0' };

const vz = (id: string, name: string, layer: string, material: string, locked: boolean, extra?: Record<string, string>) =>
  obj('veranza', id, name, layer, material, locked, extra);

export function seedScene(): SceneObject[] {
  const railings = Array.from({ length: 14 }, (_, i) => {
    const level = String(i + 5).padStart(2, '0');
    return vz(`obj-vz-41${level}`, `Balcony_Railing_L${level}`, 'CAD_Import_1204', 'Steel_Painted_Charcoal', false);
  });

  return [
    // Veranza: the worked example's wall (finish, so not in the Locked Set)
    vz('obj-vz-2041', 'Facade_Cladding_West_T1', 'ARCH_Facade', 'Terracotta_Ribbed_Red', false, FINISH),
    vz('obj-vz-2042', 'Facade_Cladding_West_T2', 'ARCH_Facade', 'Terracotta_Ribbed_Red', false, FINISH),
    vz('obj-vz-2043', 'Facade_Cladding_West_Return', 'ARCH_Facade', 'Terracotta_Ribbed_Dark', false, FINISH),
    // Veranza: locked structure
    vz('obj-vz-0007', 'Podium_Wall_East', 'ARCH_Podium', 'Concrete_Board_Formed', true, { Position: '41200, 8650, 0' }),
    vz('obj-vz-0012', 'Tower_Core_Shell', 'ARCH_Structure', 'Concrete_Smooth_Grey', true),
    vz('obj-vz-0013', 'Tower_B_Core_Shell', 'ARCH_Structure', 'Concrete_Smooth_Grey', true),
    vz('obj-vz-0021', 'Podium_Slab_L01', 'ARCH_Structure', 'Concrete_Smooth_Grey', true),
    vz('obj-vz-0022', 'Podium_Slab_L02', 'ARCH_Structure', 'Concrete_Smooth_Grey', true),
    vz('obj-vz-0031', 'Tower_A_Slab_Typical', 'ARCH_Structure', 'Concrete_Smooth_Grey', true),
    vz('obj-vz-0034', 'Transfer_Beam_L04', 'ARCH_Structure', 'Concrete_Smooth_Grey', true),
    vz('obj-vz-0040', 'Column_Grid_Podium', 'ARCH_Structure', 'Concrete_Smooth_Grey', true),
    vz('obj-vz-0052', 'Stair_Core_North', 'ARCH_Structure', 'Concrete_Smooth_Grey', true),
    vz('obj-vz-0058', 'Roof_Parapet_Tower_A', 'ARCH_Envelope', 'Concrete_Smooth_Grey', true),
    vz('obj-vz-0063', 'Retaining_Wall_South', 'SITE_Hard', 'Concrete_Board_Formed', true),
    vz('obj-vz-0071', 'Mullion_Grid_Tower_A', 'ARCH_Envelope', 'Aluminium_Powder_Bronze', true),
    // Veranza: canopy fascia (chg-0139, then chg-0144 on number 03)
    vz('obj-vz-3101', 'Canopy_Fascia_01', 'ARCH_Canopy', 'Bronze_Anodised_Dark', false, FINISH),
    vz('obj-vz-3102', 'Canopy_Fascia_02', 'ARCH_Canopy', 'Bronze_Anodised_Dark', false, FINISH),
    vz('obj-vz-3103', 'Canopy_Fascia_03', 'ARCH_Canopy', 'Bronze_Anodised_Light', false, FINISH),
    vz('obj-vz-3104', 'Canopy_Fascia_04', 'ARCH_Canopy', 'Bronze_Anodised_Dark', false, FINISH),
    // Veranza: the sun (chg-0141) and a removable temporary object (chg-0135)
    vz('obj-vz-6001', 'Sun_Main', 'LIGHTS', 'None', false, { Intensity: '0.9' }),
    vz('obj-vz-5120', 'Site_Crane_Temp', 'SITE_Temporary', 'Steel_Painted_Yellow', false, { Position: '12000, 30500, 0' }),
    // Veranza: the railings the Technical Role proposes for the Locked Set
    ...railings,

    // Alder Court
    obj('alder', 'obj-al-1101', 'Courtyard_Soffit_A', 'ARCH_Soffit', 'Oak_Slat_Natural', false),
    obj('alder', 'obj-al-1102', 'Courtyard_Soffit_B', 'ARCH_Soffit', 'Oak_Slat_Natural', false),
    obj('alder', 'obj-al-0004', 'Villa_Shell_Block_B', 'ARCH_Structure', 'Render_Lime_White', true),
    obj('alder', 'obj-al-0009', 'Pool_Basin', 'SITE_Hard', 'Tile_Mosaic_Sea', true),
    obj('alder', 'obj-al-0011', 'Roof_Slab_Block_B', 'ARCH_Structure', 'Concrete_Smooth_Grey', true),
    obj('alder', 'obj-al-0015', 'Boundary_Wall_North', 'SITE_Hard', 'Stone_Random_Rubble', true),
    obj('alder', 'obj-al-0018', 'Stair_Courtyard', 'ARCH_Structure', 'Concrete_Smooth_Grey', true),
    obj('alder', 'obj-al-0023', 'Pergola_Frame', 'ARCH_Structure', 'Timber_Dark_Stain', true),

    // Birchfield House
    obj('birchfield', 'obj-bf-0201', 'Clubhouse_Roof_Shingles', 'ARCH_Roof', 'Cedar_Shingle_Weathered', false),
    obj('birchfield', 'obj-bf-0202', 'Terrace_Deck', 'SITE_Hard', 'Teak_Oiled', false),
    obj('birchfield', 'obj-bf-0310', 'Site_Hoarding_Temp', 'SITE_Temporary', 'Plywood_Painted_Green', false),
    obj('birchfield', 'obj-bf-0002', 'Clubhouse_Frame', 'ARCH_Structure', 'Timber_Glulam', true),
    obj('birchfield', 'obj-bf-0005', 'Clubhouse_Slab', 'ARCH_Structure', 'Concrete_Polished', true),
    obj('birchfield', 'obj-bf-0008', 'Chimney_Stack', 'ARCH_Structure', 'Stone_Coursed_Grey', true),
    obj('birchfield', 'obj-bf-0014', 'Glazing_Frame_South', 'ARCH_Envelope', 'Aluminium_Powder_Black', true),
    obj('birchfield', 'obj-bf-0019', 'Retaining_Wall_Lawn', 'SITE_Hard', 'Stone_Coursed_Grey', true),
  ];
}

/** Locked counts are the known locked objects plus a number for the rest. */
export function seedLockedSets(c: Clock): Record<string, LockedSetMeta> {
  return {
    veranza: {
      lastCheckedAt: c.min(25),
      lastCheckResult: 'unchanged',
      namedBy: 'Meera',
      unknownLocked: 312 - 12,
      unlockedRecently: [],
      proposals: [
        {
          id: 'lsp-0007',
          projectId: 'veranza',
          count: 14,
          objectIds: Array.from({ length: 14 }, (_, i) => `obj-vz-41${String(i + 5).padStart(2, '0')}`),
          objectNames: Array.from({ length: 14 }, (_, i) => `Balcony_Railing_L${String(i + 5).padStart(2, '0')}`),
          reason: 'These 14 balcony railings arrived with the latest CAD import and sit on the building grid.',
          proposedBy: 'technical',
          proposedAt: c.h(5),
        },
      ],
    },
    alder: {
      lastCheckedAt: c.h(2),
      lastCheckResult: 'unchanged',
      namedBy: 'Dev',
      unknownLocked: 188 - 6,
      unlockedRecently: [],
      proposals: [],
    },
    birchfield: {
      lastCheckedAt: c.d(1),
      lastCheckResult: 'differs',
      namedBy: 'Anika',
      unknownLocked: 96 - 5,
      unlockedRecently: [],
      proposals: [],
    },
    cedar: {
      lastCheckedAt: c.d(3),
      lastCheckResult: 'unchanged',
      namedBy: 'Meera',
      unknownLocked: 0,
      unlockedRecently: [],
      proposals: [],
    },
  };
}
