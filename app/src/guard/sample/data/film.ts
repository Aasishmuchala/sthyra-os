// Film: the four separate apps, clips, storyboards and camera path checks.

import type { Clip, FilmApp, PathCheck, Storyboard } from '../../types';
import { CONCEPT_REASON } from './pictures';
import { media, type Clock } from './clock';

export const NOT_RECOVERED = 'Its code is not yet recovered.';

export function seedFilmApps(c: Clock): FilmApp[] {
  return [
    {
      id: 'render-to-film',
      name: 'Render to Film',
      does: 'Turns a rendered sequence into a graded clip with titles and sound.',
      state: 'found',
      version: '2.4',
      note: null,
      lastOpenedAt: c.d(2),
    },
    {
      id: 'maxfarm',
      name: 'MaxFarm',
      does: 'Splits an animation across the Pool, frame range by frame range.',
      state: 'not-found',
      version: null,
      note: NOT_RECOVERED,
      lastOpenedAt: null,
    },
    {
      id: 'plate',
      name: 'PLATE',
      does: 'Lays a rendered camera move over filmed site footage, matched by its tracking points.',
      state: 'found',
      version: '1.7',
      note: null,
      lastOpenedAt: c.d(6),
    },
    {
      id: 'staffage',
      name: 'STAFFAGE',
      does: 'Places people, cars and trees into a clip as cut-outs that follow the camera.',
      state: 'not-found',
      version: null,
      note: NOT_RECOVERED,
      lastOpenedAt: null,
    },
  ];
}

export function seedClips(c: Clock): Clip[] {
  const finish = (
    id: string,
    projectId: string,
    title: string,
    camera: string,
    file: string,
    alt: string,
    seconds: number,
    sourceRender: string,
    instruction: string,
    costCents: number,
    date: string,
    filedFrom: string | null,
    sentToClientAt: string | null = null,
  ): Clip => ({
    id,
    projectId,
    title,
    camera,
    label: 'finish',
    poster: media(file, alt),
    seconds,
    madeNote: { sourceRender, service: 'Higgsfield', model: 'Video Relight', instruction, costCents, date },
    watermarked: false,
    canSendToClient: true,
    cannotSendReason: null,
    sentToClientAt,
    filedFrom,
  });
  const concept = (
    id: string,
    projectId: string,
    title: string,
    camera: string | null,
    seconds: number,
    instruction: string,
    costCents: number,
    date: string,
  ): Clip => ({
    id,
    projectId,
    title,
    camera,
    label: 'concept',
    poster: media('r06.jpg', 'Concept: a sketched camera move'),
    seconds,
    madeNote: { sourceRender: null, service: 'Higgsfield', model: 'Video Sketch', instruction, costCents, date },
    watermarked: true,
    canSendToClient: false,
    cannotSendReason: CONCEPT_REASON,
    sentToClientAt: null,
    filedFrom: null,
  });

  return [
    finish(
      'clip-vz-01',
      'veranza',
      'Arrival along the promenade at dusk',
      'C07',
      'r02.jpg',
      'The towers at dusk from the promenade',
      12,
      'C07_Walk_v13, frames 0 to 300',
      'Dusk light over the rendered walk, keep every facade line.',
      240,
      c.d(2),
      'Render to Film',
    ),
    finish(
      'clip-vz-02',
      'veranza',
      'Dawn over the water',
      'C04',
      'r04.jpg',
      'The towers at dawn with mist',
      8,
      'C04_Drift_v14, frames 0 to 200',
      'Low mist on the water, calm light.',
      160,
      c.d(4),
      null,
      c.d(3),
    ),
    concept('clip-vz-03', 'veranza', 'Orbit of the tower A crown', 'C11', 6, 'A slow orbit of the crown as a pencil study.', 120, c.d(3)),
    concept('clip-vz-04', 'veranza', 'Rooftop garden walk', null, 10, 'A walk through a planted roof on tower A.', 200, c.d(5)),
    finish(
      'clip-al-01',
      'alder',
      'Pool at dusk, slow push in',
      'C01',
      'r08.jpg',
      'The villa at dusk',
      9,
      'C01_Push_v07, frames 0 to 225',
      'Relight to dusk, pool lights on.',
      180,
      c.d(1),
      'Render to Film',
    ),
  ];
}

export function seedStoryboards(c: Clock): Storyboard[] {
  return [
    {
      projectId: 'veranza',
      title: 'Veranza launch film',
      updatedAt: c.d(1),
      writtenBy: 'Meera',
      shots: [
        {
          id: 'sb-vz-1',
          n: 1,
          camera: 'C06',
          move: 'Slow drift across the water',
          seconds: 8,
          note: 'Open wide. Both towers in frame by the end.',
          media: media('r01.jpg', 'Two towers from the far bank'),
        },
        {
          id: 'sb-vz-2',
          n: 2,
          camera: 'C04',
          move: 'Push in through the mist',
          seconds: 6,
          note: 'Mist clears at the podium line.',
          media: media('r04.jpg', 'The towers at dawn with mist'),
        },
        {
          id: 'sb-vz-3',
          n: 3,
          camera: 'C07',
          move: 'Walk along the promenade',
          seconds: 12,
          note: 'Eye level, steady pace. Lamps come on near the end.',
          media: media('r02.jpg', 'The towers at dusk from the promenade'),
        },
        {
          id: 'sb-vz-4',
          n: 4,
          camera: 'C03',
          move: 'Crane up at the arrival court',
          seconds: 7,
          note: 'Hold on the canopy for two seconds.',
          media: media('r05.jpg', 'The arrival court'),
        },
        {
          id: 'sb-vz-5',
          n: 5,
          camera: 'C11',
          move: 'Orbit of the tower A crown',
          seconds: 9,
          note: 'Half orbit only. End on the sky.',
          media: media('r03.jpg', 'The towers at night'),
        },
        {
          id: 'sb-vz-6',
          n: 6,
          camera: 'C02',
          move: 'Static, lights coming on',
          seconds: 6,
          note: 'Closing shot. Leave room for the title.',
          media: media('r03.jpg', 'The towers at night'),
        },
      ],
    },
    {
      projectId: 'alder',
      title: 'Alder Court walkthrough',
      updatedAt: c.d(3),
      writtenBy: 'Anika',
      shots: [
        {
          id: 'sb-al-1',
          n: 1,
          camera: 'C01',
          move: 'Slow push in to the pool',
          seconds: 9,
          note: 'Start on the water.',
          media: media('r07.jpg', 'A villa with a pool'),
        },
        {
          id: 'sb-al-2',
          n: 2,
          camera: 'C02',
          move: 'Pan across the deck',
          seconds: 7,
          note: 'Keep the soffit in the top third.',
          media: media('r08.jpg', 'The villa at dusk'),
        },
        {
          id: 'sb-al-3',
          n: 3,
          camera: 'C03',
          move: 'Static, night',
          seconds: 5,
          note: 'Closing shot.',
          media: media('r09.jpg', 'The villa at night'),
        },
      ],
    },
    {
      projectId: 'birchfield',
      title: 'Birchfield clubhouse approach',
      updatedAt: c.d(5),
      writtenBy: 'Dev',
      shots: [
        {
          id: 'sb-bf-1',
          n: 1,
          camera: 'C01',
          move: 'Drive up the approach road',
          seconds: 10,
          note: 'Car height.',
          media: media('r10.jpg', 'A clubhouse in a landscape'),
        },
        {
          id: 'sb-bf-2',
          n: 2,
          camera: 'C02',
          move: 'Static at dusk',
          seconds: 6,
          note: 'Closing shot.',
          media: media('r11.jpg', 'The clubhouse at dusk'),
        },
      ],
    },
  ];
}

export function seedPathChecks(): Record<string, PathCheck[]> {
  return {
    veranza: [
      {
        camera: 'C07',
        frames: 300,
        findings: [
          { kind: 'clipping', atFrame: 212, text: 'The camera passes through the lamp post Lamp_Prom_014.', weight: 'problem' },
          { kind: 'speed-spike', atFrame: 140, text: 'The camera speeds up 2.6 times over four frames.', weight: 'warning' },
        ],
      },
      { camera: 'C04', frames: 200, findings: [] },
      {
        camera: 'C11',
        frames: 225,
        findings: [
          { kind: 'frame-range', atFrame: null, text: 'The render range is 0 to 240, but the path ends at frame 225.', weight: 'problem' },
          {
            kind: 'flicker-risk',
            atFrame: 60,
            text: 'Fine mullions against the sky at this distance may flicker. Consider more samples for this range.',
            weight: 'warning',
          },
        ],
      },
    ],
    alder: [{ camera: 'C01', frames: 225, findings: [] }],
    birchfield: [
      {
        camera: 'C01',
        frames: 250,
        findings: [{ kind: 'speed-spike', atFrame: 90, text: 'The camera slows sharply at the bend in the road.', weight: 'warning' }],
      },
    ],
  };
}
