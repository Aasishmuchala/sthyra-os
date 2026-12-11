// The sample scene tables. Veranza's is whole: 4,812 objects, 312 of them locked; the named objects keep their
// ids and the rest have generated, deterministic names. The other Projects list only their known objects.

import type { SceneObject, LockedSetMeta } from '../store';
import { fingerprintOf } from '../rules';
import type { Clock } from './clock';

type Kind = SceneObject['kind'];
type Origin = SceneObject['origin'];

function obj(
  projectId: string,
  id: string,
  name: string,
  layer: string,
  material: string,
  locked: boolean,
  extra: Record<string, string> = {},
  kind: Kind = 'geometry',
  origin: Origin = 'modelled',
): SceneObject {
  const object: SceneObject = {
    id,
    projectId,
    name,
    layer,
    locked,
    kind,
    origin,
    fingerprint: null,
    props: { Material: material, Layer: layer, Position: '0, 0, 0', Rotation: '0, 0, 0', Scale: '100, 100, 100', ...extra },
  };
  if (locked) object.fingerprint = fingerprintOf(object);
  return object;
}

/** Material settings on the finish objects, for property.set. */
const FINISH = { 'Bump amount': '0.3', 'UV tiling': '1.0' };

const vz = (
  id: string,
  name: string,
  layer: string,
  material: string,
  locked: boolean,
  extra?: Record<string, string>,
  kind?: Kind,
  origin?: Origin,
) => obj('veranza', id, name, layer, material, locked, extra, kind, origin);

const two = (n: number) => String(n).padStart(2, '0');
const three = (n: number) => String(n).padStart(3, '0');

/** Veranza's objects beyond the named ones: 300 locked and the unlocked rest, on the existing layers. */
function generatedVeranza(): SceneObject[] {
  const out: SceneObject[] = [];
  let n = 0;
  const add = (name: string, layer: string, material: string, locked: boolean, kind: Kind = 'geometry', origin: Origin = 'modelled') => {
    n += 1;
    out.push(vz(`obj-vz-g${String(n).padStart(4, '0')}`, name, layer, material, locked, {}, kind, origin));
  };
  const range = (count: number, each: (i: number) => void) => {
    for (let i = 1; i <= count; i += 1) each(i);
  };

  // Locked: 300
  range(40, (i) => add(`Slab_Tower_A_L${two(i)}`, 'ARCH_Structure', 'Concrete_Smooth_Grey', true));
  range(36, (i) => add(`Slab_Tower_B_L${two(i)}`, 'ARCH_Structure', 'Concrete_Smooth_Grey', true));
  range(60, (i) => add(`Column_Tower_A_${three(i)}`, 'ARCH_Structure', 'Concrete_Smooth_Grey', true));
  range(48, (i) => add(`Column_Tower_B_${three(i)}`, 'ARCH_Structure', 'Concrete_Smooth_Grey', true));
  range(24, (i) => add(`Core_Wall_A_${two(i)}`, 'ARCH_Structure', 'Concrete_Smooth_Grey', true));
  range(40, (i) => add(`Spandrel_Tower_A_L${two(i)}`, 'ARCH_Envelope', 'Aluminium_Powder_Bronze', true));
  for (const side of ['North', 'South', 'West']) {
    range(12, (i) => add(`Podium_Wall_${side}_${two(i)}`, 'ARCH_Podium', 'Concrete_Board_Formed', true));
  }
  range(16, (i) => add(`Kerb_Edge_${two(i)}`, 'SITE_Hard', 'Concrete_Board_Formed', true));

  // Unlocked: lights, canopy louvres, balcony glass from the CAD import, site barriers, facade panels
  range(12, (i) => add(`Light_Lobby_Cove_${two(i)}`, 'LIGHTS', 'None', false, 'light'));
  range(24, (i) => add(`Light_Podium_Uplight_${two(i)}`, 'LIGHTS', 'None', false, 'light'));
  range(8, (i) => add(`Light_Facade_Wash_${two(i)}`, 'LIGHTS', 'None', false, 'light'));
  range(16, (i) => add(`Light_Canopy_Down_${two(i)}`, 'LIGHTS', 'None', false, 'light'));
  range(120, (i) => add(`Canopy_Louvre_${three(i)}`, 'ARCH_Canopy', 'Bronze_Anodised_Dark', false));
  for (let level = 5; level <= 18; level += 1) {
    range(12, (i) => add(`Balcony_Glass_L${two(level)}_${two(i)}`, 'CAD_Import_1204', 'Glass_Low_Iron', false, 'geometry', 'cad-import'));
  }
  range(17, (i) => add(`Site_Barrier_${two(i)}`, 'SITE_Temporary', 'Steel_Painted_Yellow', false));
  for (const tower of ['TA', 'TB']) {
    for (let level = 1; level <= 41; level += 1) {
      range(50, (i) => add(`Facade_Panel_${tower}_L${two(level)}_${two(i)}`, 'ARCH_Facade', 'Terracotta_Ribbed_Red', false));
    }
  }
  return out;
}

export function seedScene(): SceneObject[] {
  const railings = Array.from({ length: 14 }, (_, i) => {
    const level = String(i + 5).padStart(2, '0');
    return vz(`obj-vz-41${level}`, `Balcony_Railing_L${level}`, 'CAD_Import_1204', 'Steel_Painted_Charcoal', false, {}, 'geometry', 'cad-import');
  });
  const cameras = Array.from({ length: 10 }, (_, i) =>
    vz(`obj-vz-70${two(i + 1)}`, `C${two(i + 1)}`, 'CAMERAS', 'None', false, {}, 'camera'),
  );

  const scene = [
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
    vz('obj-vz-0071', 'Mullion_Grid_Tower_A', 'ARCH_Envelope', 'Aluminium_Powder_Bronze', true, { Vertices: '184,220' }),
    // Veranza: canopy fascia (chg-0139, then chg-0144 on number 03)
    vz('obj-vz-3101', 'Canopy_Fascia_01', 'ARCH_Canopy', 'Bronze_Anodised_Dark', false, FINISH),
    vz('obj-vz-3102', 'Canopy_Fascia_02', 'ARCH_Canopy', 'Bronze_Anodised_Dark', false, FINISH),
    vz('obj-vz-3103', 'Canopy_Fascia_03', 'ARCH_Canopy', 'Bronze_Anodised_Light', false, FINISH),
    vz('obj-vz-3104', 'Canopy_Fascia_04', 'ARCH_Canopy', 'Bronze_Anodised_Dark', false, FINISH),
    // Veranza: the sun (chg-0141) and a removable temporary object (chg-0135)
    vz('obj-vz-6001', 'Sun_Main', 'LIGHTS', 'None', false, { Intensity: '0.9' }, 'light'),
    vz('obj-vz-5120', 'Site_Crane_Temp', 'SITE_Temporary', 'Steel_Painted_Yellow', false, { Position: '12000, 30500, 0' }),
    // Veranza: the site hoarding set aside by chg-0130 (kept)
    vz('obj-vz-5131', 'Site_Hoarding_North', 'Sthyra_Set_Aside', 'Plywood_Painted_Green', false, { Layer: 'Sthyra_Set_Aside' }),
    vz('obj-vz-5132', 'Site_Hoarding_East', 'Sthyra_Set_Aside', 'Plywood_Painted_Green', false, { Layer: 'Sthyra_Set_Aside' }),
    // Veranza: the railings the Technical Role proposes for the Locked Set
    ...railings,
    // Veranza: the cameras of the shot book
    ...cameras,
    ...generatedVeranza(),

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

  // Birchfield's last check found Chimney_Stack moved: its locked state is from before it shifted 40 mm.
  const chimney = scene.find((o) => o.id === 'obj-bf-0008')!;
  chimney.props.Position = '0, 40, 0';
  return scene;
}

/** Locked counts are the known locked objects plus a number for the rest. Veranza lists all of its objects. */
export function seedLockedSets(c: Clock): Record<string, LockedSetMeta> {
  return {
    veranza: {
      lastCheckedAt: c.min(25),
      lastCheckResult: 'unchanged',
      namedBy: 'Meera',
      unknownLocked: 0,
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
