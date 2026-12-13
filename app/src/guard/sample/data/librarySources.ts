// The Sources in detail, what can be found on them, the sample downloads waiting to be filed by hand,
// the linked Library folders, and the facts the Holding Folder's checks find. Area `librarySources` (T10).

import type { ByHandFile, HoldingItemDetail, LibraryFolder, SourceDetail, SourceResult } from '../../types';
import { media, type Clock } from './clock';

const MB = 1024 * 1024;

type Fact = HoldingItemDetail['facts'][number];

/** What the Guard knows about a Source beyond the Connector row. */
export type SourceExtra = Omit<SourceDetail, 'id' | 'name' | 'sourceClass' | 'state' | 'stateText' | 'itemCount'>;

/** A search result as the sample keeps it: the public fields plus the file it downloads as and what its checks find. */
export interface SourceResultSeed extends Omit<SourceResult, 'inLibrary'> {
  fileName: string;
  /** Already filed before Sthyra OS kept count. */
  seededInLibrary: boolean;
  facts: Fact[];
}

/** A sample download waiting to be filed by hand, with what its checks find. */
export interface ByHandFileSeed extends ByHandFile {
  facts: Fact[];
}

export function seedSourceExtras(c: Clock): Record<string, SourceExtra> {
  return {
    polyhaven: {
      route: "Poly Haven's published route for programs: search and download, no sign-in",
      licence: 'CC0, free for any use',
      account: null,
      termsReadAt: c.d(41),
      whyThisClass: 'Every asset is CC0, and Poly Haven publishes a route for programs to search and download. Nothing needs an account.',
      hosts: ['polyhaven.com'],
      fetches: 'by-itself',
    },
    ambientcg: {
      route: "ambientCG's published route for programs: search and download, no sign-in",
      licence: 'CC0, free for any use',
      account: null,
      termsReadAt: c.d(41),
      whyThisClass: 'Every material is CC0, and ambientCG publishes a route for programs to search and download. Nothing needs an account.',
      hosts: ['ambientcg.com'],
      fetches: 'by-itself',
    },
    sketchfab: {
      route: "Sketchfab's official download route, on the studio's account",
      licence: 'Set by each artist, most often CC BY 4.0. The licence travels with each model.',
      account: 'Studio account',
      termsReadAt: c.d(38),
      whyThisClass:
        "Its terms allow the official route on the studio's own account, with a person choosing each model. A program may not fetch in bulk.",
      hosts: ['sketchfab.com'],
      fetches: 'one-at-a-time',
    },
    poliigon: {
      route: 'None for programs. Its terms name only its own pages and its own app.',
      licence: 'Poliigon standard licence',
      account: 'Studio account',
      termsReadAt: c.d(12),
      whyThisClass:
        'Its terms do not say a program may download on the studio\'s account. The question is asked in writing; until the answer comes, a person downloads.',
      hosts: ['poliigon.com'],
      fetches: 'by-a-person',
    },
    cosmos: {
      route: 'None for programs outside its own browser inside 3ds Max.',
      licence: 'Chaos Cosmos licence',
      account: 'Studio account',
      termsReadAt: c.d(12),
      whyThisClass:
        'Its terms cover its own browser inside 3ds Max only. The question is asked in writing; until the answer comes, a person downloads.',
      hosts: ['cosmos.chaos.com'],
      fetches: 'by-a-person',
    },
  };
}

const mapsFacts = (maps: string, resolution: string, warning: string | null = null): Fact[] => [
  { label: 'Maps', value: maps, flag: 'ok' },
  { label: 'Resolution', value: resolution, flag: 'ok' },
  ...(warning ? [{ label: 'Worth knowing', value: warning, flag: 'warning' as const }] : []),
];

const assetFacts = (
  polygons: string,
  largestTexture: string,
  scale: string,
  format: string,
  proxy: string,
  rendererFit: string,
  warnings: string[] = [],
): Fact[] => {
  const flag = (label: string): Fact['flag'] => (warnings.includes(label) ? 'warning' : 'ok');
  return [
    { label: 'Polygons', value: polygons, flag: flag('Polygons') },
    { label: 'Largest texture', value: largestTexture, flag: flag('Largest texture') },
    { label: 'Scale', value: scale, flag: flag('Scale') },
    { label: 'Format', value: format, flag: flag('Format') },
    { label: 'Proxy present', value: proxy, flag: flag('Proxy present') },
    { label: 'Renderer fit', value: rendererFit, flag: flag('Renderer fit') },
  ];
};

export function seedSourceResults(): SourceResultSeed[] {
  const pbr = 'Colour, roughness, normal, displacement';
  const open = (
    id: string,
    sourceId: string,
    name: string,
    fileName: string,
    detail: string,
    sizeMb: number,
    seededInLibrary: boolean,
    facts: Fact[],
    kind: SourceResult['kind'] = 'material',
    pic: SourceResult['media'] = null,
  ): SourceResultSeed => ({
    id,
    sourceId,
    name,
    kind,
    media: pic,
    licence: 'CC0, free for any use',
    detail,
    sizeBytes: sizeMb * MB,
    fileName,
    seededInLibrary,
    facts,
  });
  return [
    open('res-ph-01', 'polyhaven', 'Travertine slab', 'travertine_slab_4k.zip', 'Cross-cut travertine, filled pores, 4K maps.', 64, false, mapsFacts(pbr, '4096 × 4096'), 'material', media('ref-travertine.jpg', 'A honed travertine wall, close')),
    open('res-ph-02', 'polyhaven', 'Concrete, board-formed', 'concrete_board_formed_4k.zip', 'Board-formed concrete, 150 mm boards.', 58, true, mapsFacts(pbr, '4096 × 4096')),
    open('res-ph-03', 'polyhaven', 'Teak, oiled', 'teak_oiled_4k.zip', 'Oiled teak decking boards.', 51, true, mapsFacts(pbr, '4096 × 4096')),
    open('res-ph-04', 'polyhaven', 'Lime render, white', 'lime_render_white_4k.zip', 'Hand-trowelled lime render.', 47, true, mapsFacts(pbr, '4096 × 4096')),
    open('res-ph-05', 'polyhaven', 'Granite, flamed grey', 'granite_flamed_grey_2k.zip', 'Flamed grey granite paving.', 22, false, mapsFacts('Colour, roughness, normal', '2048 × 2048', 'No displacement map; the largest map is 2K')),
    open('res-ph-06', 'polyhaven', 'Potted fig tree', 'potted_fig_tree.zip', 'Indoor fig in a clay pot, 1.6 m.', 96, false, assetFacts('86,200', '4096 × 4096', 'Metres, converted to millimetres', 'glTF 2.0', 'No; made when it is filed', 'Converts cleanly to V-Ray 7', ['Proxy present']), 'asset'),
    open('res-acg-01', 'ambientcg', 'Concrete, smooth grey', 'Concrete034_4K.zip', 'Smooth cast concrete with faint form ties.', 61, true, mapsFacts(pbr, '4096 × 4096')),
    open('res-acg-02', 'ambientcg', 'Limestone, sawn', 'Rock051_4K.zip', 'Sawn limestone, soft cream.', 55, true, mapsFacts(pbr, '4096 × 4096')),
    open('res-acg-03', 'ambientcg', 'Terrazzo, white chips', 'Terrazzo011_4K.zip', 'White terrazzo with grey and black chips.', 49, false, mapsFacts(pbr, '4096 × 4096')),
    open('res-acg-04', 'ambientcg', 'Paving, sandstone setts', 'PavingStones128_4K.zip', 'Sandstone setts, 100 × 200 mm.', 72, false, mapsFacts(pbr, '4096 × 4096')),
    open('res-acg-05', 'ambientcg', 'Fabric, linen natural', 'Fabric062_2K.zip', 'Natural linen weave for upholstery.', 18, false, mapsFacts('Colour, roughness, normal', '2048 × 2048', 'The largest map is 2K')),
    open('res-acg-06', 'ambientcg', 'Metal, perforated', 'MetalPlates009_4K.zip', 'Perforated metal sheet, 5 mm holes.', 40, false, mapsFacts('Colour, roughness, normal, opacity', '4096 × 4096')),
    {
      id: 'res-sf-01',
      sourceId: 'sketchfab',
      name: 'Bistro chair, bentwood',
      kind: 'asset',
      media: null,
      licence: 'CC BY 4.0',
      detail: 'Bentwood bistro chair. Credit the artist in the deliverable notes.',
      sizeBytes: 34 * MB,
      fileName: 'bistro_chair_bentwood.fbx',
      seededInLibrary: false,
      facts: assetFacts('24,600', '2048 × 2048', 'Centimetres, converted to millimetres', 'FBX 2020', 'No; small enough without one', 'Converts cleanly to V-Ray 7', ['Scale']),
    },
    {
      id: 'res-sf-02',
      sourceId: 'sketchfab',
      name: 'Lounge chair, teak',
      kind: 'asset',
      media: null,
      licence: 'CC BY 4.0',
      detail: 'Outdoor lounge chair with cushions.',
      sizeBytes: 41 * MB,
      fileName: 'lounge_chair_teak.fbx',
      seededInLibrary: true,
      facts: assetFacts('38,900', '4096 × 4096', 'Millimetres, as expected', 'FBX 2020', 'No; small enough without one', 'Converts cleanly to V-Ray 7'),
    },
    {
      id: 'res-sf-03',
      sourceId: 'sketchfab',
      name: 'Bicycle, city',
      kind: 'asset',
      media: null,
      licence: 'CC BY 4.0',
      detail: 'A parked city bicycle for street entourage.',
      sizeBytes: 22 * MB,
      fileName: 'city_bicycle.fbx',
      seededInLibrary: false,
      facts: assetFacts('61,300', '2048 × 2048', 'Millimetres, as expected', 'FBX 2020', 'No; small enough without one', 'Two materials need converting to V-Ray', ['Renderer fit']),
    },
    {
      id: 'res-sf-04',
      sourceId: 'sketchfab',
      name: 'Planter, concrete bowl',
      kind: 'asset',
      media: null,
      licence: 'CC BY-NC 4.0',
      detail: 'Low concrete bowl planter. Not for commercial use: check before a client image.',
      sizeBytes: 9 * MB,
      fileName: 'concrete_bowl_planter.fbx',
      seededInLibrary: false,
      facts: assetFacts('6,200', '2048 × 2048', 'Millimetres, as expected', 'FBX 2020', 'No; small enough without one', 'Converts cleanly to V-Ray 7'),
    },
  ];
}

export function seedByHandFiles(): ByHandFileSeed[] {
  return [
    {
      fileName: 'walnut_crown_cut_4k.zip',
      sizeBytes: 44 * MB,
      kind: 'material',
      facts: mapsFacts('Colour, roughness, normal, gloss', '4096 × 4096'),
    },
    {
      fileName: 'brass_brushed_aged.zip',
      sizeBytes: 27 * MB,
      kind: 'material',
      facts: mapsFacts('Colour, roughness, normal', '2048 × 2048', 'No displacement map; the largest map is 2K'),
    },
    {
      fileName: 'reception_desk_curved.max',
      sizeBytes: 63 * MB,
      kind: 'asset',
      facts: assetFacts('142,800', '4096 × 4096', 'Millimetres, as expected', '3ds Max 2024 scene', 'No; one is made when it is filed', 'V-Ray materials, as expected', ['Polygons', 'Proxy present']),
    },
    {
      fileName: 'acacia_tree_young.fbx',
      sizeBytes: 88 * MB,
      kind: 'asset',
      facts: assetFacts('412,000', '8192 × 8192', 'Inches, converted to millimetres', 'FBX 2019', 'Yes, a V-Ray proxy beside it', 'Converts cleanly to V-Ray 7', ['Polygons', 'Largest texture', 'Scale']),
    },
    {
      fileName: 'texture_pack_setup.exe',
      sizeBytes: 3 * MB,
      kind: 'other',
      facts: [],
    },
  ];
}

/** What the checks found on the seeded Holding Folder items. */
export function seedHoldingFacts(): Record<string, Fact[]> {
  return {
    'hold-01': mapsFacts('Colour, roughness, normal, displacement', '4096 × 4096'),
    'hold-02': [],
    'hold-03': [
      { label: 'Polygons', value: 'Being counted', flag: null },
      { label: 'Largest texture', value: '4096 × 4096', flag: 'ok' },
      { label: 'Format', value: 'FBX 2020', flag: 'ok' },
    ],
    'hold-04': [{ label: 'Maps', value: 'Colour, roughness, normal', flag: 'ok' }],
    'hold-05': [],
    'hold-06': mapsFacts('Colour, roughness, normal, displacement', '4096 × 4096'),
    'hold-07': assetFacts('18,400', '2048 × 2048', 'Millimetres, as expected', 'FBX 2020', 'No; small enough without one', 'Converts cleanly to V-Ray 7'),
  };
}

export function seedLibraryFolders(c: Clock): LibraryFolder[] {
  return [
    {
      id: 'lf-01',
      path: 'D:\\Sthyra\\Library',
      label: 'Studio Library',
      storage: 'workstation',
      state: 'indexed',
      itemCount: 1284,
      indexedAt: c.min(25),
      progress: null,
    },
    {
      id: 'lf-02',
      path: '\\\\studio-nas\\library\\materials',
      label: 'Materials on the NAS',
      storage: 'nas',
      state: 'indexed',
      itemCount: 3517,
      indexedAt: c.h(2),
      progress: null,
    },
    {
      id: 'lf-03',
      path: '\\\\studio-nas\\library\\assets-2026',
      label: 'Assets 2026',
      storage: 'nas',
      state: 'indexing',
      itemCount: 806,
      indexedAt: null,
      progress: 0.62,
    },
    {
      id: 'lf-04',
      path: 'E:\\Archive\\Textures 2019',
      label: 'Texture archive 2019',
      storage: 'external-drive',
      state: 'drive-offline',
      itemCount: 2140,
      indexedAt: c.d(9),
      progress: null,
    },
  ];
}
