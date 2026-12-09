// Pictures: Scene Edit, Finish and Concept. A Concept is watermarked and never delivered.

import type { Picture } from '../../types';
import { media, type Clock } from './clock';

export const CONCEPT_REASON = 'A Concept can never be delivered to a client.';

export function seedPictures(c: Clock): Picture[] {
  const sceneEdit = (
    id: string,
    projectId: string,
    title: string,
    camera: string | null,
    file: string,
    alt: string,
    sourceRender: string,
    date: string,
    sentToClientAt: string | null = null,
  ): Picture => ({
    id,
    projectId,
    label: 'scene-edit',
    title,
    camera,
    media: media(file, alt),
    madeNote: { sourceRender, service: 'V-Ray 7 in 3ds Max', model: null, instruction: null, costCents: 0, date },
    watermarked: false,
    preservationFlag: null,
    canSendToClient: true,
    cannotSendReason: null,
    sentToClientAt,
  });

  const finish = (
    id: string,
    projectId: string,
    title: string,
    camera: string,
    file: string,
    alt: string,
    sourceRender: string,
    instruction: string,
    costCents: number,
    date: string,
    preservationFlag: string | null = null,
  ): Picture => ({
    id,
    projectId,
    label: 'finish',
    title,
    camera,
    media: media(file, alt),
    madeNote: { sourceRender, service: 'Higgsfield', model: 'Relight', instruction, costCents, date },
    watermarked: false,
    preservationFlag,
    canSendToClient: true,
    cannotSendReason: null,
    sentToClientAt: null,
  });

  const concept = (id: string, projectId: string, title: string, instruction: string, costCents: number, date: string): Picture => ({
    id,
    projectId,
    label: 'concept',
    title,
    camera: null,
    media: media('r06.jpg', 'Concept: the towers as a pencil sketch'),
    madeNote: { sourceRender: null, service: 'Higgsfield', model: 'Sketch', instruction, costCents, date },
    watermarked: true,
    preservationFlag: null,
    canSendToClient: false,
    cannotSendReason: CONCEPT_REASON,
    sentToClientAt: null,
  });

  return [
    // Trifecta Veranza: 5 Scene Edit, 4 Finish, 3 Concept
    sceneEdit('pic-vz-01', 'veranza', 'Towers by the water, day', 'C01', 'r01.jpg', 'Two towers by the water, day', 'C01_Day_v14.exr', c.h(6), c.d(1)),
    sceneEdit('pic-vz-02', 'veranza', 'West facade in terracotta', 'C10', 'ba-before.jpg', 'The west facade in ribbed terracotta', 'Region render, west facade', c.min(14)),
    sceneEdit('pic-vz-03', 'veranza', 'Clay preview of the massing', 'C05', 'r05.jpg', 'The towers as a white clay preview', 'C05_Clay_v14.exr', c.d(3)),
    sceneEdit('pic-vz-04', 'veranza', 'Towers from the far bank, day', 'C06', 'r01.jpg', 'Two towers from the far bank, day', 'C06_Day_v13.exr', c.d(4)),
    sceneEdit('pic-vz-05', 'veranza', 'West facade from the water', 'C10', 'r01.jpg', 'The west facade from the water', 'C10_Day_v14.exr', c.h(7)),
    finish('pic-vz-06', 'veranza', 'Dusk relight of camera C01', 'C01', 'r02.jpg', 'The towers at dusk', 'C01_Day_v14.exr', 'Relight to dusk, warm interiors on, keep every facade line.', 60, c.d(1)),
    finish('pic-vz-07', 'veranza', 'Night relight of camera C02', 'C02', 'r03.jpg', 'The towers at night', 'C02_Day_v14.exr', 'Relight to night, lobby glow, calm water.', 60, c.d(1)),
    finish('pic-vz-08', 'veranza', 'Dawn mist of camera C04', 'C04', 'r04.jpg', 'The towers at dawn with mist', 'C04_Day_v14.exr', 'Dawn light with low mist over the water.', 75, c.d(2), 'The mist softened the top six floors of tower B. Compare the facade lines with the source render before sending.'),
    finish('pic-vz-09', 'veranza', 'Dusk relight of camera C07', 'C07', 'r02.jpg', 'The towers at dusk from the promenade', 'C07_Day_v13.exr', 'Relight to dusk, keep the promenade lamps off.', 60, c.d(4)),
    concept('pic-vz-10', 'veranza', 'Entrance canopy as a sketch', 'A pencil sketch of the entrance with a deeper canopy.', 45, c.d(3)),
    concept('pic-vz-11', 'veranza', 'Rooftop garden study', 'A sketch of a planted roof on tower A.', 45, c.d(3)),
    concept('pic-vz-12', 'veranza', 'Waterfront promenade study', 'A sketch of the promenade with a timber boardwalk.', 45, c.d(5)),

    // Alder Court
    sceneEdit('pic-al-01', 'alder', 'Villa and pool, day', 'C01', 'r07.jpg', 'A villa with a pool, day', 'C01_Day_v07.exr', c.d(2), c.d(2)),
    sceneEdit('pic-al-02', 'alder', 'Courtyard soffit in natural oak', null, 'ba2-after.jpg', 'The villa soffit in natural oak', 'Region render, courtyard soffit', c.h(2.1)),
    sceneEdit('pic-al-03', 'alder', 'Villa at night', 'C03', 'r09.jpg', 'The villa at night', 'C03_Night_v07.exr', c.d(2)),
    finish('pic-al-04', 'alder', 'Dusk relight of camera C01', 'C01', 'r08.jpg', 'The villa at dusk', 'C01_Day_v07.exr', 'Relight to dusk, warm interiors, pool lights on.', 60, c.d(1)),

    // Birchfield House: Scene Edit only, as an NDA Project
    sceneEdit('pic-bf-01', 'birchfield', 'Clubhouse in its landscape, day', 'C01', 'r10.jpg', 'A clubhouse in a landscape, day', 'C01_Day_v22.exr', c.d(2)),
    sceneEdit('pic-bf-02', 'birchfield', 'Clubhouse at dusk', 'C02', 'r11.jpg', 'The clubhouse at dusk', 'C02_Dusk_v22.exr', c.d(1), c.d(1)),
    sceneEdit('pic-bf-03', 'birchfield', 'Clubhouse terrace, day', 'C03', 'r10.jpg', 'The clubhouse terrace, day', 'C03_Day_v21.exr', c.d(6)),
  ];
}
