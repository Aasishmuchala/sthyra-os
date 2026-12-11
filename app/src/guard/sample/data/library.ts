// The studio Library, the Holding Folder and the sample pictures for search by picture.

import type { HoldingCheck, HoldingItem, LibraryItem, LicenceNote, SamplePicture } from '../../types';
import { media, type Clock } from './clock';

const MB = 1024 * 1024;

export function seedLibrary(c: Clock): LibraryItem[] {
  const note = (source: string, licence: string, account: string | null, date: string): LicenceNote => ({
    source,
    licence,
    account,
    date,
  });
  const material = (
    id: string,
    name: string,
    category: string,
    swatch: string,
    tags: string[],
    licenceNote: LicenceNote | null,
    sourceId: string | null,
    usedIn: string[],
    detail: string,
    addedAt: string,
  ): LibraryItem => ({
    id,
    kind: 'material',
    name,
    category,
    tags,
    media: null,
    swatch,
    licenceNote,
    sourceId,
    addedAt,
    usedIn,
    generated: false,
    detail,
  });
  const asset = (
    id: string,
    name: string,
    category: string,
    tags: string[],
    licenceNote: LicenceNote | null,
    sourceId: string | null,
    usedIn: string[],
    detail: string,
    addedAt: string,
    generated = false,
  ): LibraryItem => ({
    id,
    kind: 'asset',
    name,
    category,
    tags,
    media: null,
    swatch: null,
    licenceNote,
    sourceId,
    addedAt,
    usedIn,
    generated,
    detail,
  });

  const cc0 = 'CC0, free for any use';

  return [
    // 15 materials with flat, muted swatches
    {
      ...material('lib-m01', 'Travertine, honed', 'Stone', '#D9CBB4', ['travertine', 'stone', 'warm', 'facade'], note('Built by MatForge from a reference photo', 'Studio own', null, c.min(14)), null, ['Trifecta Veranza'], 'V-Ray material built from ref-travertine.jpg. Honed finish, soft pores, 600 × 1200 mm tiles.', c.min(14)),
      media: media('ref-travertine.jpg', 'A honed travertine wall, close'),
    },
    material('lib-m02', 'Terracotta, ribbed red', 'Ceramic', '#A8644B', ['terracotta', 'ribbed', 'facade', 'red'], null, null, ['Trifecta Veranza'], 'Ribbed terracotta baguettes, 40 mm ribs. Was in the studio folders before Sthyra OS.', c.d(120)),
    material('lib-m03', 'Terracotta, ribbed dark', 'Ceramic', '#7A4A3A', ['terracotta', 'ribbed', 'facade', 'dark'], null, null, ['Trifecta Veranza'], 'Darker kiln run of the ribbed terracotta.', c.d(120)),
    material('lib-m04', 'Concrete, board-formed', 'Concrete', '#A9A49B', ['concrete', 'board', 'podium'], note('Poly Haven', cc0, null, c.d(60)), 'polyhaven', ['Trifecta Veranza'], 'Board-formed concrete, 150 mm boards, light weathering.', c.d(60)),
    material('lib-m05', 'Concrete, smooth grey', 'Concrete', '#B7B5B0', ['concrete', 'smooth', 'grey'], note('ambientCG', cc0, null, c.d(58)), 'ambientcg', ['Trifecta Veranza', 'Alder Court'], 'Smooth cast concrete with faint form ties.', c.d(58)),
    material('lib-m06', 'Bronze, anodised dark', 'Metal', '#5B4A3C', ['bronze', 'anodised', 'metal', 'fascia'], note('Poliigon', 'Poliigon standard licence', 'Studio account', c.d(30)), 'poliigon', ['Trifecta Veranza'], 'Dark anodised bronze with a fine brushed grain.', c.d(30)),
    material('lib-m07', 'Bronze, anodised light', 'Metal', '#8C735A', ['bronze', 'anodised', 'metal'], note('Poliigon', 'Poliigon standard licence', 'Studio account', c.d(30)), 'poliigon', ['Trifecta Veranza'], 'Light anodised bronze.', c.d(30)),
    material('lib-m08', 'Oak slat, natural', 'Timber', '#B89A74', ['oak', 'timber', 'slat', 'soffit', 'wood'], note('Chaos Cosmos', 'Chaos Cosmos licence', 'Studio account', c.d(20)), 'cosmos', ['Alder Court'], 'Natural oak slats, 45 mm with 15 mm gaps.', c.d(20)),
    material('lib-m09', 'Timber, dark stain', 'Timber', '#4E3B2E', ['timber', 'stain', 'dark', 'wood'], null, null, ['Alder Court'], 'Dark stained timber. Was in the studio folders before Sthyra OS.', c.d(200)),
    material('lib-m10', 'Teak, oiled', 'Timber', '#8E6A48', ['teak', 'deck', 'timber', 'wood'], note('Poly Haven', cc0, null, c.d(44)), 'polyhaven', ['Birchfield House'], 'Oiled teak decking boards.', c.d(44)),
    material('lib-m11', 'Cedar shingle, weathered', 'Timber', '#8B8176', ['cedar', 'shingle', 'roof', 'wood'], null, null, ['Birchfield House'], 'Silver-grey weathered shingles. Was in the studio folders before Sthyra OS.', c.d(240)),
    material('lib-m12', 'Limestone, sawn', 'Stone', '#CFC6B4', ['limestone', 'stone', 'warm'], note('ambientCG', cc0, null, c.d(15)), 'ambientcg', [], 'Sawn limestone, soft cream.', c.d(15)),
    material('lib-m13', 'Lime render, white', 'Plaster', '#E4E0D6', ['render', 'lime', 'plaster', 'white'], note('Poly Haven', cc0, null, c.d(70)), 'polyhaven', ['Alder Court'], 'Hand-trowelled lime render.', c.d(70)),
    material('lib-m14', 'Brick, clinker grey', 'Masonry', '#6F6B66', ['brick', 'clinker', 'grey'], null, null, [], 'Grey clinker brick. Was in the studio folders before Sthyra OS.', c.d(300)),
    material('lib-m15', 'Glass, low-iron', 'Glass', '#C9D3D2', ['glass', 'glazing', 'clear'], note('Chaos Cosmos', 'Chaos Cosmos licence', 'Studio account', c.d(90)), 'cosmos', ['Trifecta Veranza', 'Birchfield House'], 'Low-iron glazing with a slight green edge.', c.d(90)),

    // 9 assets
    asset('lib-a01', 'Olive tree, mature', 'Planting', ['tree', 'olive', 'planting'], note('Chaos Cosmos', 'Chaos Cosmos licence', 'Studio account', c.d(40)), 'cosmos', ['Alder Court'], 'V-Ray proxy, 4.2 m tall, three growth variations.', c.d(40)),
    asset('lib-a02', 'Lounge chair, teak', 'Furniture', ['chair', 'outdoor', 'teak'], note('Sketchfab', 'CC BY 4.0', 'Studio account', c.d(25)), 'sketchfab', ['Birchfield House'], 'Outdoor lounge chair with cushions. Credit the artist in the deliverable notes.', c.d(25)),
    asset('lib-a03', 'Pendant light, brass', 'Lighting', ['pendant', 'light', 'brass'], null, null, ['Trifecta Veranza'], 'Brass pendant for the lobby. Was in the studio folders before Sthyra OS.', c.d(400)),
    asset('lib-a04', 'Sailing boat, 9 m', 'Vehicles', ['boat', 'water', 'entourage'], null, null, ['Trifecta Veranza'], 'Moored sailing boat. Was in the studio folders before Sthyra OS.', c.d(380)),
    asset('lib-a05', 'Ornamental grass clump', 'Planting', ['grass', 'planting', 'landscape'], note('Poly Haven', cc0, null, c.d(33)), 'polyhaven', ['Birchfield House'], 'Scatter-ready grass clump, five variations.', c.d(33)),
    asset('lib-a06', 'Street lamp, slim', 'Lighting', ['lamp', 'street', 'exterior'], note('Poliigon', 'Poliigon standard licence', 'Studio account', c.d(12)), 'poliigon', ['Trifecta Veranza'], 'Slim promenade lamp with an IES profile.', c.d(12)),
    asset('lib-a07', 'Parked hatchback', 'Vehicles', ['car', 'entourage'], null, null, ['Alder Court'], 'Parked hatchback, three paint colours. Was in the studio folders before Sthyra OS.', c.d(500)),
    asset('lib-a08', 'Background shrub mass', 'Planting', ['shrub', 'background', 'planting'], note('Higgsfield', 'Generated, studio own', 'Studio account', c.d(6)), null, ['Trifecta Veranza'], 'A soft mass of mixed shrubs for the far edge of the site.', c.d(6), true),
    asset('lib-a09', 'Dining table, oak', 'Furniture', ['table', 'oak', 'interior'], note('Chaos Cosmos', 'Chaos Cosmos licence', 'Studio account', c.d(9)), 'cosmos', [], 'Oak dining table for eight.', c.d(9)),
  ];
}

export function seedSamplePictures(): SamplePicture[] {
  return [
    { id: 'sp-travertine', label: 'Travertine wall', media: media('ref-travertine.jpg', 'A honed travertine wall, close') },
    { id: 'sp-oak-soffit', label: 'Oak soffit', media: media('ba2-after.jpg', 'The villa soffit in natural oak') },
    { id: 'sp-terracotta', label: 'Terracotta facade', media: media('ba-before.jpg', 'The west facade in ribbed terracotta') },
  ];
}

export function seedPictureMatches(): Record<string, { itemId: string; similarity: number }[]> {
  return {
    'sp-travertine': [
      { itemId: 'lib-m01', similarity: 0.96 },
      { itemId: 'lib-m12', similarity: 0.88 },
      { itemId: 'lib-m13', similarity: 0.71 },
      { itemId: 'lib-m04', similarity: 0.58 },
    ],
    'sp-oak-soffit': [
      { itemId: 'lib-m08', similarity: 0.94 },
      { itemId: 'lib-m10', similarity: 0.79 },
      { itemId: 'lib-a09', similarity: 0.66 },
      { itemId: 'lib-m09', similarity: 0.61 },
    ],
    'sp-terracotta': [
      { itemId: 'lib-m02', similarity: 0.95 },
      { itemId: 'lib-m03', similarity: 0.9 },
      { itemId: 'lib-m14', similarity: 0.62 },
    ],
  };
}

const check = (name: string, state: HoldingCheck['state'], detail: string | null = null): HoldingCheck => ({
  name,
  state,
  detail,
});

export function seedHolding(c: Clock): HoldingItem[] {
  return [
    {
      id: 'hold-01',
      fileName: 'rough_plaster_02_4k.zip',
      sourceId: 'polyhaven',
      sourceName: 'Poly Haven',
      arrivedAt: c.h(3),
      sizeBytes: 86 * MB,
      kind: 'material',
      state: 'passed',
      licenceNote: { source: 'Poly Haven', licence: 'CC0, free for any use', account: null, date: c.h(3) },
      origin: 'by-itself',
      checks: [
        check('File type', 'passed', 'ZIP of PNG maps, as expected'),
        check('Virus scan', 'passed', null),
        check('Opened with embedded scripts blocked', 'not-needed', 'Not a scene file'),
        check('Texture size', 'passed', '4096 × 4096'),
        check('Format', 'passed', 'PNG, linear normal map'),
        check('Renderer fit', 'passed', 'Converts cleanly to V-Ray 7'),
      ],
    },
    {
      id: 'hold-02',
      fileName: 'garden_bench_teak.max',
      sourceId: 'sketchfab',
      sourceName: 'Sketchfab',
      arrivedAt: c.h(5),
      sizeBytes: 42 * MB,
      kind: 'asset',
      state: 'failed',
      licenceNote: { source: 'Sketchfab', licence: 'CC BY 4.0', account: 'Studio account', date: c.h(5) },
      origin: 'one-at-a-time',
      checks: [
        check('File type', 'passed', '3ds Max scene'),
        check('Virus scan', 'passed', null),
        check('Opened with embedded scripts blocked', 'failed', 'The file carries an embedded startup script. It was blocked and the file was not opened further.'),
        check('Polygon count', 'waiting', null),
        check('Scale', 'waiting', null),
        check('Proxy present', 'waiting', null),
      ],
    },
    {
      id: 'hold-03',
      fileName: 'jacaranda_tree_mature.fbx',
      sourceId: 'cosmos',
      sourceName: 'Chaos Cosmos',
      arrivedAt: c.min(20),
      sizeBytes: 128 * MB,
      kind: 'asset',
      state: 'checking',
      licenceNote: { source: 'Chaos Cosmos', licence: 'Chaos Cosmos licence', account: 'Studio account', date: c.min(20) },
      origin: 'by-hand',
      checks: [
        check('File type', 'passed', 'FBX 2020'),
        check('Virus scan', 'passed', null),
        check('Opened with embedded scripts blocked', 'not-needed', 'Not a scene file'),
        check('Polygon count', 'running', 'Counting in a background 3ds Max job'),
        check('Scale', 'waiting', null),
        check('Proxy present', 'waiting', null),
      ],
    },
    {
      id: 'hold-04',
      fileName: 'brushed_steel_panel.zip',
      sourceId: 'poliigon',
      sourceName: 'Poliigon',
      arrivedAt: c.min(8),
      sizeBytes: 54 * MB,
      kind: 'material',
      state: 'checking',
      licenceNote: { source: 'Poliigon', licence: 'Poliigon standard licence', account: 'Studio account', date: c.min(8) },
      origin: 'by-hand',
      checks: [
        check('File type', 'passed', 'ZIP of JPG maps'),
        check('Virus scan', 'running', null),
        check('Opened with embedded scripts blocked', 'not-needed', 'Not a scene file'),
        check('Texture size', 'waiting', null),
        check('Renderer fit', 'waiting', null),
      ],
    },
    {
      id: 'hold-05',
      fileName: 'outdoor_lantern_set.rar',
      sourceId: 'poliigon',
      sourceName: 'Poliigon',
      arrivedAt: c.d(1),
      sizeBytes: 31 * MB,
      kind: 'asset',
      state: 'failed',
      licenceNote: { source: 'Poliigon', licence: 'Poliigon standard licence', account: 'Studio account', date: c.d(1) },
      origin: 'by-hand',
      checks: [
        check('File type', 'failed', 'Says lantern models; holds an executable installer'),
        check('Virus scan', 'waiting', null),
        check('Opened with embedded scripts blocked', 'waiting', null),
      ],
    },
    // Filed by hand: every check passed, and the Licence Note is not written yet (rule HF).
    {
      id: 'hold-06',
      fileName: 'oak_veneer_quarter_cut.zip',
      sourceId: 'poliigon',
      sourceName: 'Poliigon',
      arrivedAt: c.h(2),
      sizeBytes: 38 * MB,
      kind: 'material',
      state: 'passed',
      licenceNote: null,
      origin: 'by-hand',
      checks: [
        check('File type', 'passed', 'ZIP of JPG maps'),
        check('Virus scan', 'passed', null),
        check('Opened with embedded scripts blocked', 'not-needed', 'Not a scene file'),
        check('Texture size', 'passed', '4096 × 4096'),
        check('Renderer fit', 'passed', 'Converts cleanly to V-Ray 7'),
      ],
    },
    {
      id: 'hold-07',
      fileName: 'planter_box_corten.fbx',
      sourceId: 'cosmos',
      sourceName: 'Chaos Cosmos',
      arrivedAt: c.h(1),
      sizeBytes: 12 * MB,
      kind: 'asset',
      state: 'passed',
      licenceNote: { source: 'Chaos Cosmos', licence: '', account: 'Studio account', date: c.h(1) },
      origin: 'by-hand',
      checks: [
        check('File type', 'passed', 'FBX 2020'),
        check('Virus scan', 'passed', null),
        check('Opened with embedded scripts blocked', 'not-needed', 'Not a scene file'),
        check('Polygon count', 'passed', '18,400 polygons'),
        check('Scale', 'passed', 'Millimetres, as expected'),
      ],
    },
  ];
}

/** What a Holding Folder item becomes when it is filed into the Library. */
export const HOLDING_RESULTS: Record<string, { name: string; category: string; swatch: string | null; tags: string[]; detail: string; licence: string }> = {
  'hold-01': { name: 'Plaster, rough', category: 'Plaster', swatch: '#D6D1C6', tags: ['plaster', 'rough', 'wall'], detail: 'Rough plaster, 4K maps, converted to V-Ray 7.', licence: 'CC0, free for any use' },
  'hold-02': { name: 'Garden bench, teak', category: 'Furniture', swatch: null, tags: ['bench', 'teak', 'outdoor'], detail: 'Teak garden bench.', licence: 'CC BY 4.0' },
  'hold-03': { name: 'Jacaranda tree, mature', category: 'Planting', swatch: null, tags: ['tree', 'jacaranda', 'planting'], detail: 'Mature jacaranda tree.', licence: 'Chaos Cosmos licence' },
  'hold-04': { name: 'Steel panel, brushed', category: 'Metal', swatch: '#9A9C9E', tags: ['steel', 'brushed', 'metal'], detail: 'Brushed steel panel.', licence: 'Poliigon standard licence' },
  'hold-05': { name: 'Outdoor lantern set', category: 'Lighting', swatch: null, tags: ['lantern', 'outdoor'], detail: 'Outdoor lanterns.', licence: 'Poliigon standard licence' },
  'hold-06': { name: 'Oak veneer, quarter cut', category: 'Timber', swatch: '#A88462', tags: ['oak', 'veneer', 'timber', 'wood'], detail: 'Quarter-cut oak veneer, 4K maps.', licence: 'Poliigon standard licence' },
  'hold-07': { name: 'Planter box, corten', category: 'Planting', swatch: null, tags: ['planter', 'corten', 'outdoor'], detail: 'Corten planter box, 1200 mm long.', licence: 'Chaos Cosmos licence' },
};
