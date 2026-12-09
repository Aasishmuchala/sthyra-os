// The shot books. Veranza's ten cameras reuse r01 to r04 (and r05 for one draft).

import type { ClientNote, Shot } from '../../types';
import { media, type Clock } from './clock';

const V14 = 'Veranza_Tower_A_v14.max';
const V13 = 'Veranza_Tower_A_v13.max';

export function seedShots(c: Clock): Shot[] {
  const note = (
    id: string,
    text: string,
    receivedAt: string,
    state: ClientNote['state'] = 'open',
    conflict: ClientNote['conflict'] = null,
    from = 'Trifecta design team',
  ): ClientNote => ({ id, text, from, receivedAt, state, conflict });

  const vz = (
    n: number,
    status: Shot['status'],
    file: string,
    alt: string,
    scene: string,
    renderedAt: string,
    notes: ClientNote[],
    aiSpendCents: number,
    renderHours: number,
    revisionRounds: number,
  ): Shot => ({
    id: `shot-vz-c${String(n).padStart(2, '0')}`,
    projectId: 'veranza',
    camera: `C${String(n).padStart(2, '0')}`,
    status,
    latestRender: media(file, alt),
    renderedFromScene: scene,
    renderedAt,
    resolution: '5120 × 2880',
    notes,
    aiSpendCents,
    renderHours,
    revisionRounds,
  });

  return [
    vz(1, 'approved', 'r01.jpg', 'Camera C01: the towers by the water, day', V14, c.h(6), [
      note('note-0101', 'Lovely. Approved for the brochure cover.', c.d(1), 'done'),
    ], 420, 6.5, 3),
    vz(2, 'approved', 'r02.jpg', 'Camera C02: the towers at dusk', V14, c.d(1), [], 180, 5, 2),
    vz(3, 'sent', 'r03.jpg', 'Camera C03: the towers at night', V14, c.d(1), [
      note('note-0301', 'The lobby glow reads a little orange. Can it be closer to the daylight white?', c.h(20)),
      note('note-0302', 'Please brighten the waterline lights by the jetty.', c.h(20)),
    ], 0, 7.5, 2),
    vz(4, 'sent', 'r04.jpg', 'Camera C04: the towers at dawn with mist', V14, c.d(2), [
      note('note-0401', 'Can the podium wall step back 300 mm at the entrance?', c.h(18), 'open', {
        with: 'locked-set',
        text: 'Podium_Wall_East is in the Locked Set. A person must unlock it in Rules before it can move.',
      }),
    ], 240, 6, 1),
    vz(5, 'draft', 'r05.jpg', 'Camera C05: clay preview of the towers', V14, c.d(3), [], 0, 0.5, 0),
    vz(6, 'sent', 'r01.jpg', 'Camera C06: the towers from the far bank, day', V13, c.d(4), [
      note('note-0601', 'Try the podium in red brick for this view.', c.d(3), 'open', {
        with: 'standing-rule',
        text: 'Keep the podium in board-formed concrete.',
      }),
    ], 60, 4.5, 1),
    vz(7, 'draft', 'r02.jpg', 'Camera C07: the towers at dusk from the promenade', V13, c.d(4), [], 0, 3, 0),
    vz(8, 'approved', 'r03.jpg', 'Camera C08: the towers at night from the bridge', V13, c.d(5), [
      note('note-0801', 'Approved. Thank you.', c.d(4), 'done'),
    ], 0, 8, 2),
    vz(9, 'sent', 'r04.jpg', 'Camera C09: the towers at dawn, close', V14, c.h(9), [
      note('note-0901', 'The mist hides too much of tower B. Thin it slightly.', c.h(5)),
    ], 120, 5.5, 1),
    vz(10, 'draft', 'r01.jpg', 'Camera C10: the west facade from the water', V14, c.h(7), [], 0, 2, 0),

    // Alder Court
    { id: 'shot-al-c01', projectId: 'alder', camera: 'C01', status: 'approved', latestRender: media('r07.jpg', 'Camera C01: the villa and pool, day'), renderedFromScene: 'Alder_Court_Block_B_v07.max', renderedAt: c.d(2), resolution: '4096 × 2304', notes: [note('note-a101', 'Approved.', c.d(2), 'done', null, 'Alder Court client')], aiSpendCents: 60, renderHours: 4, revisionRounds: 2 },
    { id: 'shot-al-c02', projectId: 'alder', camera: 'C02', status: 'sent', latestRender: media('r08.jpg', 'Camera C02: the villa at dusk'), renderedFromScene: 'Alder_Court_Block_B_v06.max', renderedAt: c.d(3), resolution: '4096 × 2304', notes: [note('note-a201', 'Warmer light in the living room, please.', c.d(1), 'open', null, 'Alder Court client')], aiSpendCents: 0, renderHours: 5.5, revisionRounds: 1 },
    { id: 'shot-al-c03', projectId: 'alder', camera: 'C03', status: 'draft', latestRender: media('r09.jpg', 'Camera C03: the villa at night'), renderedFromScene: 'Alder_Court_Block_B_v07.max', renderedAt: c.d(2), resolution: '4096 × 2304', notes: [], aiSpendCents: 0, renderHours: 3, revisionRounds: 0 },

    // Birchfield House
    { id: 'shot-bf-c01', projectId: 'birchfield', camera: 'C01', status: 'approved', latestRender: media('r10.jpg', 'Camera C01: the clubhouse in its landscape, day'), renderedFromScene: 'Birchfield_House_v22.max', renderedAt: c.d(2), resolution: '4096 × 2304', notes: [], aiSpendCents: 0, renderHours: 4.5, revisionRounds: 1 },
    { id: 'shot-bf-c02', projectId: 'birchfield', camera: 'C02', status: 'sent', latestRender: media('r11.jpg', 'Camera C02: the clubhouse at dusk'), renderedFromScene: 'Birchfield_House_v22.max', renderedAt: c.d(1), resolution: '4096 × 2304', notes: [note('note-b201', 'Can the terrace lanterns be on?', c.h(20), 'open', null, 'Birchfield client')], aiSpendCents: 0, renderHours: 5, revisionRounds: 1 },
    { id: 'shot-bf-c03', projectId: 'birchfield', camera: 'C03', status: 'draft', latestRender: media('r10.jpg', 'Camera C03: the clubhouse terrace, day'), renderedFromScene: 'Birchfield_House_v21.max', renderedAt: c.d(6), resolution: '4096 × 2304', notes: [], aiSpendCents: 0, renderHours: 2.5, revisionRounds: 0 },
  ];
}
