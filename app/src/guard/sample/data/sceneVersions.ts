// Scene version seeds (T6): the numbered files of each Project's scene, and what changed between neighbours.
// "Saved" is when the file was last written; the attached file is saved in place while a person works in it.

import type { SceneComparisonRow, SceneVersion } from '../../types';
import type { Clock } from './clock';

const MB = 1024 * 1024;

/** A version as the area keeps it: whether it is attached is read from the Project. */
export type StoredVersion = Omit<SceneVersion, 'isAttached'> & { path: string };

/** Rows between neighbouring versions, keyed `<older id>><newer id>`. */
export type PairRows = Record<string, SceneComparisonRow[]>;

const pairKey = (projectId: string, older: number, newer: number) => `${versionId(projectId, older)}>${versionId(projectId, newer)}`;

export const versionId = (projectId: string, version: number) => `ver-${projectId}-${version}`;

function versions(
  projectId: string,
  folder: string,
  base: string,
  list: { n: number; at: string; by: string; mb: number; note: string }[],
): StoredVersion[] {
  return list.map(({ n, at, by, mb, note }) => {
    const fileName = `${base}_v${String(n).padStart(2, '0')}.max`;
    return {
      id: versionId(projectId, n),
      projectId,
      fileName,
      path: `${folder}\\${fileName}`,
      version: n,
      savedAt: at,
      savedBy: by,
      sizeBytes: mb * MB,
      note,
    };
  });
}

const row = (
  kind: SceneComparisonRow['kind'],
  objectName: string,
  detail: string,
  locked = false,
  changeId: string | null = null,
): SceneComparisonRow => ({ kind, objectName, detail, locked, changeId });

export function seedVersions(c: Clock): StoredVersion[] {
  const P = 'P:\\Projects\\2026';
  return [
    ...versions('veranza', `${P}\\Trifecta Veranza\\Scenes`, 'Veranza_Tower_A', [
      { n: 10, at: c.d(24), by: 'Meera', mb: 2410, note: "Massing replaced by the architect's model." },
      { n: 11, at: c.d(17), by: 'Dev', mb: 2520, note: 'Facade panels and glazing in.' },
      { n: 12, at: c.d(10), by: 'Meera', mb: 2640, note: 'Podium and landscape merged.' },
      { n: 13, at: c.d(4), by: 'Meera', mb: 2790, note: 'Before the canopy materials.' },
      { n: 14, at: c.min(12), by: 'Meera', mb: 2860, note: 'Canopy, sun and site clean-up.' },
    ]),
    ...versions('alder', `${P}\\Alder Court\\Scenes`, 'Alder_Court_Block_B', [
      { n: 5, at: c.d(14), by: 'Dev', mb: 1610, note: 'Block B shell from the architect.' },
      { n: 6, at: c.d(6), by: 'Dev', mb: 1690, note: 'Courtyard and pool.' },
      { n: 7, at: c.h(2), by: 'Dev', mb: 1720, note: 'Soffit materials.' },
    ]),
    ...versions('birchfield', `${P}\\Birchfield House\\Scenes`, 'Birchfield_House', [
      { n: 20, at: c.d(12), by: 'Anika', mb: 1120, note: 'Clubhouse roof rebuilt.' },
      { n: 21, at: c.d(5), by: 'Anika', mb: 1170, note: 'Terrace deck and lawn.' },
      { n: 22, at: c.d(1), by: 'Anika', mb: 1180, note: 'Saved again before the client call.' },
    ]),
    ...versions('cedar', `${P}\\Cedar Row\\Scenes`, 'Cedar_Row_Massing', [
      { n: 2, at: c.d(3), by: 'Dev', mb: 210, note: 'Massing for the planning drawings.' },
    ]),
  ];
}

export function seedPairRows(): PairRows {
  return {
    [pairKey('veranza', 10, 11)]: [
      row('added', 'Facade_Cladding_West_T1', 'New on ARCH_Facade'),
      row('added', 'Facade_Cladding_West_T2', 'New on ARCH_Facade'),
      row('added', 'Mullion_Grid_Tower_A', 'New on ARCH_Envelope', true),
      row('removed', 'Massing_Tower_A_Placeholder', 'Was on MASSING'),
    ],
    [pairKey('veranza', 11, 12)]: [
      row('added', 'Podium_Wall_East', "New on ARCH_Podium, from the architect's model", true),
      row('added', 'Retaining_Wall_South', 'New on SITE_Hard', true),
      row('reshaped', 'Roof_Parapet_Tower_A', 'Height 1,100 mm to 1,200 mm', true),
      row('material', 'Facade_Cladding_West_Return', 'Terracotta_Ribbed_Red to Terracotta_Ribbed_Dark'),
    ],
    [pairKey('veranza', 12, 13)]: [
      row('set-aside', 'Site_Hoarding_North', 'From SITE_Temporary to the Sthyra set-aside layer', false, 'chg-0130'),
      row('set-aside', 'Site_Hoarding_East', 'From SITE_Temporary to the Sthyra set-aside layer', false, 'chg-0130'),
      row('moved', 'Planter_Podium_03', '1.2 m west'),
    ],
    [pairKey('veranza', 13, 14)]: [
      row('moved', 'Entrance_Canopy_Glass', '450 mm north'),
      row('material', 'Canopy_Fascia_02', 'Aluminium_Brushed to Bronze_Anodised_Dark', false, 'chg-0139'),
      row('material', 'Canopy_Fascia_03', 'Bronze_Anodised_Dark to Bronze_Anodised_Light', false, 'chg-0144'),
      row('light', 'Sun_Main', 'Intensity 1.2 to 0.9', false, 'chg-0141'),
    ],
    [pairKey('alder', 5, 6)]: [
      row('added', 'Pool_Basin', 'New on SITE_Hard', true),
      row('added', 'Pergola_Frame', 'New on ARCH_Structure', true),
      row('material', 'Boundary_Wall_North', 'Render_Lime_White to Stone_Random_Rubble', true),
    ],
    [pairKey('alder', 6, 7)]: [
      row('material', 'Courtyard_Soffit_A', 'Timber_Dark_Stain to Oak_Slat_Natural', false, 'chg-0061'),
      row('material', 'Courtyard_Soffit_B', 'Timber_Dark_Stain to Oak_Slat_Natural', false, 'chg-0061'),
    ],
    [pairKey('birchfield', 20, 21)]: [
      row('added', 'Terrace_Deck', 'New on SITE_Hard'),
      row('reshaped', 'Retaining_Wall_Lawn', 'Length 18 m to 21 m', true),
    ],
    // Birchfield 21 to 22 was saved again with nothing different.
    [pairKey('birchfield', 21, 22)]: [],
  };
}
