// What a picture can be made from: real renders and viewport grabs. A Finish only ever starts from a real render.

import type { PictureSource } from '../../types';
import { media } from './clock';

/** A source as the area keeps it: which Project it belongs to, and whether a Finish from it moves the outlines. */
export interface StoredPictureSource extends PictureSource {
  projectId: string;
  /** A Finish made from this render comes back with outlines that moved. */
  flagsFinish: boolean;
}

export const FINISH_NEEDS_RENDER = 'A Finish starts from a real render. A picture made from a viewport grab is a Concept.';

/** What the Guard writes on a Finish from the flagged source. */
export const OUTLINES_MOVED =
  'The outlines of the tower B crown moved against the source render. Compare it with the source before sending, or keep it as a Concept instead.';

/** Prices come from the Guard, in cents. */
export const PICTURE_PRICES = { finish: 60, concept: 45 } as const;

export function seedPictureSources(): StoredPictureSource[] {
  const render = (
    id: string,
    projectId: string,
    camera: string,
    fileName: string,
    file: string,
    alt: string,
    flagsFinish = false,
  ): StoredPictureSource => ({
    id,
    projectId,
    kind: 'render',
    title: `Camera ${camera} render`,
    camera,
    fileName,
    media: media(file, alt),
    flagsFinish,
  });
  const grab = (
    id: string,
    projectId: string,
    title: string,
    camera: string | null,
    fileName: string,
    file: string,
    alt: string,
  ): StoredPictureSource => ({
    id,
    projectId,
    kind: 'viewport-grab',
    title,
    camera,
    fileName,
    media: media(file, alt),
    flagsFinish: false,
  });

  return [
    // Trifecta Veranza: five renders, two viewport grabs
    render('src-vz-c01', 'veranza', 'C01', 'C01_Day_v14.exr', 'r01.jpg', 'Two towers by the water, day'),
    render('src-vz-c02', 'veranza', 'C02', 'C02_Day_v14.exr', 'r01.jpg', 'The towers from the east bank, day'),
    render('src-vz-c04', 'veranza', 'C04', 'C04_Day_v14.exr', 'r01.jpg', 'The towers from the water, early light', true),
    render('src-vz-c07', 'veranza', 'C07', 'C07_Day_v13.exr', 'r01.jpg', 'The towers from the promenade, day'),
    render('src-vz-c10', 'veranza', 'C10', 'C10_Day_v14.exr', 'r01.jpg', 'The west facade from the water'),
    grab('src-vz-g01', 'veranza', 'Arrival court, viewport', 'C03', 'Grab_C03_viewport.png', 'r05.jpg', 'The arrival court in the 3ds Max viewport'),
    grab(
      'src-vz-g02',
      'veranza',
      'Roof of tower A, viewport',
      null,
      'Grab_TowerA_roof.png',
      'r05.jpg',
      'The roof of tower A in the 3ds Max viewport',
    ),

    // Alder Court
    render('src-al-c01', 'alder', 'C01', 'C01_Day_v07.exr', 'r07.jpg', 'A villa with a pool, day'),
    render('src-al-c03', 'alder', 'C03', 'C03_Night_v07.exr', 'r09.jpg', 'The villa at night'),
    grab('src-al-g01', 'alder', 'Pool deck, viewport', 'C02', 'Grab_C02_viewport.png', 'r07.jpg', 'The pool deck in the 3ds Max viewport'),

    // Birchfield House: listed, but an NDA Project sends no picture out
    render('src-bf-c01', 'birchfield', 'C01', 'C01_Day_v22.exr', 'r10.jpg', 'A clubhouse in a landscape, day'),
    render('src-bf-c02', 'birchfield', 'C02', 'C02_Dusk_v22.exr', 'r11.jpg', 'The clubhouse at dusk'),
  ];
}
