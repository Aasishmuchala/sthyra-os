// What the Library knows about each item beyond its card: a material's maps, an asset's facts, the folder it
// lives in, and what is incomplete about it. Keyed by Library item id.

export interface ItemMap {
  name: string;
  resolution: string;
  present: boolean;
}

export interface ItemFact {
  label: string;
  value: string;
  flag: 'ok' | 'warning' | null;
}

export interface ItemExtra {
  folderPath: string;
  maps?: ItemMap[];
  facts?: ItemFact[];
  /** Plain sentences, in addition to what follows from absent maps. */
  incomplete?: string[];
  /** The asset has a V-Ray proxy, so it is placed as one. */
  proxy?: boolean;
}

const MATERIALS = 'L:\\Library\\Materials';
const ASSETS = 'L:\\Library\\Assets';

const map = (name: string, resolution: string, present = true): ItemMap => ({ name, resolution, present });
const absent = (name: string): ItemMap => ({ name, resolution: '', present: false });
const fact = (label: string, value: string, flag: ItemFact['flag'] = 'ok'): ItemFact => ({ label, value, flag });

/** The full set: colour, roughness, normal, height. */
const full = (resolution: string): ItemMap[] => [
  map('Colour', resolution),
  map('Roughness', resolution),
  map('Normal', resolution),
  map('Height', resolution),
];

export const ITEM_EXTRAS: Record<string, ItemExtra> = {
  'lib-m01': { folderPath: `${MATERIALS}\\Stone\\Travertine_Honed`, maps: full('4K') },
  'lib-m02': {
    folderPath: `${MATERIALS}\\Ceramic\\Terracotta_Ribbed_Red`,
    maps: [map('Colour', '2K'), absent('Roughness'), map('Normal', '2K'), absent('Height')],
  },
  'lib-m03': {
    folderPath: `${MATERIALS}\\Ceramic\\Terracotta_Ribbed_Dark`,
    maps: [map('Colour', '1K'), absent('Roughness'), map('Normal', '1K'), absent('Height')],
  },
  'lib-m04': { folderPath: `${MATERIALS}\\Concrete\\Concrete_Board_Formed`, maps: full('4K') },
  'lib-m05': { folderPath: `${MATERIALS}\\Concrete\\Concrete_Smooth_Grey`, maps: full('4K') },
  'lib-m06': { folderPath: `${MATERIALS}\\Metal\\Bronze_Anodised_Dark`, maps: [...full('4K'), map('Metalness', '4K')] },
  'lib-m07': { folderPath: `${MATERIALS}\\Metal\\Bronze_Anodised_Light`, maps: [...full('4K'), map('Metalness', '4K')] },
  'lib-m08': { folderPath: `${MATERIALS}\\Timber\\Oak_Slat_Natural`, maps: full('4K') },
  'lib-m09': {
    folderPath: `${MATERIALS}\\Timber\\Timber_Dark_Stain`,
    maps: [map('Colour', '1K'), absent('Roughness'), absent('Normal'), absent('Height')],
  },
  'lib-m10': { folderPath: `${MATERIALS}\\Timber\\Teak_Oiled`, maps: full('2K') },
  'lib-m11': {
    folderPath: `${MATERIALS}\\Timber\\Cedar_Shingle_Weathered`,
    maps: [map('Colour', '2K'), map('Roughness', '2K'), absent('Normal'), map('Height', '2K')],
  },
  'lib-m12': { folderPath: `${MATERIALS}\\Stone\\Limestone_Sawn`, maps: full('4K') },
  'lib-m13': { folderPath: `${MATERIALS}\\Plaster\\Lime_Render_White`, maps: full('4K') },
  'lib-m14': {
    folderPath: `${MATERIALS}\\Masonry\\Brick_Clinker_Grey`,
    maps: [map('Colour', '1K'), map('Roughness', '1K'), absent('Normal'), absent('Height')],
  },
  'lib-m15': {
    folderPath: `${MATERIALS}\\Glass\\Glass_Low_Iron`,
    maps: [map('Colour', '2K'), map('Roughness', '2K'), absent('Normal'), absent('Height')],
  },

  'lib-a01': {
    folderPath: `${ASSETS}\\Planting\\Olive_Tree_Mature`,
    proxy: true,
    facts: [
      fact('Polygons', '2.4 million, 18,000 as a proxy'),
      fact('Largest texture', '4K'),
      fact('Scale', 'Real-world, 4.2 m tall'),
      fact('Format', '3ds Max 2025 scene'),
      fact('Proxy', 'V-Ray proxy, three variations'),
      fact('Renderer fit', 'V-Ray 7 materials'),
    ],
  },
  'lib-a02': {
    folderPath: `${ASSETS}\\Furniture\\Lounge_Chair_Teak`,
    facts: [
      fact('Polygons', '186,000'),
      fact('Largest texture', '2K'),
      fact('Scale', 'Real-world, 780 mm seat height'),
      fact('Format', 'FBX, converted to a 3ds Max scene'),
      fact('Proxy', 'None', null),
      fact('Renderer fit', 'V-Ray 7 materials'),
    ],
  },
  'lib-a03': {
    folderPath: `${ASSETS}\\Lighting\\Pendant_Brass`,
    facts: [
      fact('Polygons', '41,000'),
      fact('Largest texture', '1K', 'warning'),
      fact('Scale', 'Was 10 times too large; scaled on filing', 'warning'),
      fact('Format', '3ds Max 2019 scene'),
      fact('Proxy', 'None', null),
      fact('Renderer fit', 'Corona materials, not V-Ray', 'warning'),
    ],
    incomplete: ['Largest texture is 1K', 'Its materials are Corona, not V-Ray'],
  },
  'lib-a04': {
    folderPath: `${ASSETS}\\Vehicles\\Sailing_Boat_9m`,
    facts: [
      fact('Polygons', '1.1 million', 'warning'),
      fact('Largest texture', '2K'),
      fact('Scale', 'Real-world, 9 m long'),
      fact('Format', '3ds Max 2021 scene'),
      fact('Proxy', 'None', 'warning'),
      fact('Renderer fit', 'V-Ray 5 materials'),
    ],
    incomplete: ['No proxy for 1.1 million polygons'],
  },
  'lib-a05': {
    folderPath: `${ASSETS}\\Planting\\Ornamental_Grass_Clump`,
    proxy: true,
    facts: [
      fact('Polygons', '96,000, 4,000 as a proxy'),
      fact('Largest texture', '2K'),
      fact('Scale', 'Real-world, 0.6 m tall'),
      fact('Format', '3ds Max 2025 scene'),
      fact('Proxy', 'V-Ray proxy, five variations'),
      fact('Renderer fit', 'V-Ray 7 materials'),
    ],
  },
  'lib-a06': {
    folderPath: `${ASSETS}\\Lighting\\Street_Lamp_Slim`,
    facts: [
      fact('Polygons', '12,000'),
      fact('Largest texture', '2K'),
      fact('Scale', 'Real-world, 4.5 m tall'),
      fact('Format', '3ds Max 2024 scene'),
      fact('Proxy', 'None', null),
      fact('Renderer fit', 'V-Ray 7 materials, with an IES profile'),
    ],
  },
  'lib-a07': {
    folderPath: `${ASSETS}\\Vehicles\\Parked_Hatchback`,
    facts: [
      fact('Polygons', '640,000'),
      fact('Largest texture', '1K', 'warning'),
      fact('Scale', 'Real-world, 4.1 m long'),
      fact('Format', 'OBJ, converted to a 3ds Max scene'),
      fact('Proxy', 'None', null),
      fact('Renderer fit', 'Standard materials only', 'warning'),
    ],
    incomplete: ['Largest texture is 1K', 'Standard materials only; no V-Ray materials'],
  },
  'lib-a08': {
    folderPath: `${ASSETS}\\Generated\\Background_Shrub_Mass`,
    proxy: true,
    facts: [
      fact('Polygons', '310,000, 9,000 as a proxy'),
      fact('Largest texture', '2K'),
      fact('Scale', 'Real-world, 1.4 m tall'),
      fact('Format', 'Generated mesh, converted to a 3ds Max scene'),
      fact('Proxy', 'V-Ray proxy'),
      fact('Renderer fit', 'V-Ray 7 materials; close up the leaves read as soft', 'warning'),
    ],
    incomplete: ['Leaves read as soft close up'],
  },
  'lib-a09': {
    folderPath: `${ASSETS}\\Furniture\\Dining_Table_Oak`,
    facts: [
      fact('Polygons', '58,000'),
      fact('Largest texture', '4K'),
      fact('Scale', 'Real-world, 2.4 m long'),
      fact('Format', '3ds Max 2025 scene'),
      fact('Proxy', 'None', null),
      fact('Renderer fit', 'V-Ray 7 materials'),
    ],
  },
};

/** Pictures of one's own: the sample cannot read the picture, so the file name picks one of these sets. */
export const OWN_PICTURE_MATCHES: { itemId: string; similarity: number }[][] = [
  [
    { itemId: 'lib-m01', similarity: 0.91 },
    { itemId: 'lib-m12', similarity: 0.84 },
    { itemId: 'lib-m13', similarity: 0.69 },
  ],
  [
    { itemId: 'lib-m08', similarity: 0.89 },
    { itemId: 'lib-m10', similarity: 0.77 },
    { itemId: 'lib-m09', similarity: 0.64 },
    { itemId: 'lib-a09', similarity: 0.55 },
  ],
  [
    { itemId: 'lib-m05', similarity: 0.87 },
    { itemId: 'lib-m04', similarity: 0.81 },
    { itemId: 'lib-m14', similarity: 0.58 },
  ],
];
