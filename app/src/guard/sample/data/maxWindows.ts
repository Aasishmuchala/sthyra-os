// The 3ds Max windows on this workstation (WS-01). Every window runs 3ds Max 2026.3.

import type { MaxWindow } from '../store';
import type { Clock } from './clock';
import { DEV } from './seats';

const MAX = '3ds Max 2026.3';
const VRAY = 'V-Ray 7';
const P = 'P:\\Projects\\2026';

export function seedMaxWindows(c: Clock): MaxWindow[] {
  const window = (w: Omit<MaxWindow, 'maxVersion' | 'renderer' | 'inProject' | 'openElsewhere'> & Partial<MaxWindow>): MaxWindow => ({
    maxVersion: MAX,
    renderer: VRAY,
    inProject: true,
    openElsewhere: null,
    ...w,
  });
  return [
    window({ id: 'mw-01', fileName: 'Veranza_Tower_A_v14.max', path: `${P}\\Trifecta Veranza\\Scenes\\Veranza_Tower_A_v14.max`, state: 'connected', attachedToProjectId: 'veranza', objectCount: 4812 }),
    window({ id: 'mw-02', fileName: 'Cedar_Row_Massing_v02.max', path: `${P}\\Cedar Row\\Scenes\\Cedar_Row_Massing_v02.max`, state: 'connected', attachedToProjectId: null, objectCount: 640 }),
    window({ id: 'mw-03', fileName: 'Untitled_test_scene.max', path: 'D:\\Scratch\\Untitled_test_scene.max', state: 'connected', attachedToProjectId: null, objectCount: 12, inProject: false }),
    window({
      id: 'mw-04',
      fileName: 'Veranza_Podium_Landscape_v06.max',
      path: `${P}\\Trifecta Veranza\\Scenes\\Veranza_Podium_Landscape_v06.max`,
      state: 'connected',
      attachedToProjectId: null,
      objectCount: 1210,
      openElsewhere: { person: DEV, workstation: 'WS-02', since: c.h(1) },
    }),
    // The other Projects' Attached Scenes, as the existing data has them.
    window({ id: 'mw-05', fileName: 'Alder_Court_Block_B_v07.max', path: `${P}\\Alder Court\\Scenes\\Alder_Court_Block_B_v07.max`, state: 'busy', attachedToProjectId: 'alder', objectCount: 2946 }),
    window({ id: 'mw-06', fileName: 'Birchfield_House_v22.max', path: `${P}\\Birchfield House\\Scenes\\Birchfield_House_v22.max`, state: 'connected', attachedToProjectId: 'birchfield', objectCount: 1570 }),
  ];
}
