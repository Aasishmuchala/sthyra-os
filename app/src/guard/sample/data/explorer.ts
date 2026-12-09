// The Project Explorer's files. Linked from each Project folder, never copied.

import type { ExplorerItem } from '../../types';
import { media, type Clock } from './clock';

const MB = 1024 * 1024;

export function seedExplorer(c: Clock): ExplorerItem[] {
  const vz = 'P:\\Projects\\2026\\Trifecta Veranza';
  const al = 'P:\\Projects\\2026\\Alder Court';
  const bf = 'P:\\Projects\\2026\\Birchfield House';
  const cd = 'P:\\Projects\\2026\\Cedar Row';
  return [
    // Trifecta Veranza: 4 scenes, 6 references, 8 outputs
    { id: 'ex-vz-s1', projectId: 'veranza', section: 'scenes', name: 'Veranza_Tower_A_v14.max', path: `${vz}\\Scenes\\Veranza_Tower_A_v14.max`, type: 'max', sizeBytes: 2860 * MB, modifiedAt: c.min(12), media: null, isAttached: true, note: 'Thumbnail embedded in the scene' },
    { id: 'ex-vz-s2', projectId: 'veranza', section: 'scenes', name: 'Veranza_Tower_A_v13.max', path: `${vz}\\Scenes\\Veranza_Tower_A_v13.max`, type: 'max', sizeBytes: 2790 * MB, modifiedAt: c.d(4), media: null },
    { id: 'ex-vz-s3', projectId: 'veranza', section: 'scenes', name: 'Veranza_Podium_Landscape_v06.max', path: `${vz}\\Scenes\\Veranza_Podium_Landscape_v06.max`, type: 'max', sizeBytes: 1410 * MB, modifiedAt: c.d(2), media: null, missingFiles: 3, note: 'Three textures are missing from the Project folder' },
    { id: 'ex-vz-s4', projectId: 'veranza', section: 'scenes', name: 'Veranza_Lobby_Interior_v03.max', path: `${vz}\\Scenes\\Veranza_Lobby_Interior_v03.max`, type: 'max', sizeBytes: 960 * MB, modifiedAt: c.d(8), media: null },
    { id: 'ex-vz-r1', projectId: 'veranza', section: 'references', name: 'ref-travertine.jpg', path: `${vz}\\References\\ref-travertine.jpg`, type: 'image', sizeBytes: 0.1 * MB, modifiedAt: c.min(40), media: media('ref-travertine.jpg', 'A honed travertine wall, close'), note: 'Attached to the chat by Meera' },
    { id: 'ex-vz-r2', projectId: 'veranza', section: 'references', name: 'Veranza_Facade_Elevations.pdf', path: `${vz}\\References\\Veranza_Facade_Elevations.pdf`, type: 'pdf', sizeBytes: 14.2 * MB, modifiedAt: c.d(12), media: null },
    { id: 'ex-vz-r3', projectId: 'veranza', section: 'references', name: 'Veranza_Site_Plan.dwg', path: `${vz}\\References\\Veranza_Site_Plan.dwg`, type: 'dwg', sizeBytes: 6.8 * MB, modifiedAt: c.d(21), media: null },
    { id: 'ex-vz-r4', projectId: 'veranza', section: 'references', name: 'Client_Material_Board.pdf', path: `${vz}\\References\\Client_Material_Board.pdf`, type: 'pdf', sizeBytes: 22.5 * MB, modifiedAt: c.d(9), media: null },
    { id: 'ex-vz-r5', projectId: 'veranza', section: 'references', name: 'Terracotta_Sample_Photo.jpg', path: `${vz}\\References\\Terracotta_Sample_Photo.jpg`, type: 'image', sizeBytes: 3.1 * MB, modifiedAt: c.d(14), media: null },
    { id: 'ex-vz-r6', projectId: 'veranza', section: 'references', name: 'Lobby_Reference_Night.jpg', path: `${vz}\\References\\Lobby_Reference_Night.jpg`, type: 'image', sizeBytes: 2.4 * MB, modifiedAt: c.d(10), media: null },
    { id: 'ex-vz-o1', projectId: 'veranza', section: 'outputs', name: 'C01_Day_v14.jpg', path: `${vz}\\Outputs\\C01_Day_v14.jpg`, type: 'image', sizeBytes: 9.6 * MB, modifiedAt: c.h(6), media: media('r01.jpg', 'Two towers by the water, day'), outputLabel: 'scene-edit' },
    { id: 'ex-vz-o2', projectId: 'veranza', section: 'outputs', name: 'C01_Day_v14.exr', path: `${vz}\\Outputs\\C01_Day_v14.exr`, type: 'exr', sizeBytes: 182 * MB, modifiedAt: c.h(6), media: null, outputLabel: 'scene-edit' },
    { id: 'ex-vz-o3', projectId: 'veranza', section: 'outputs', name: 'C01_Dusk_Finish.jpg', path: `${vz}\\Outputs\\C01_Dusk_Finish.jpg`, type: 'image', sizeBytes: 8.9 * MB, modifiedAt: c.d(1), media: media('r02.jpg', 'The towers at dusk'), outputLabel: 'finish' },
    { id: 'ex-vz-o4', projectId: 'veranza', section: 'outputs', name: 'C02_Night_Finish.jpg', path: `${vz}\\Outputs\\C02_Night_Finish.jpg`, type: 'image', sizeBytes: 8.1 * MB, modifiedAt: c.d(1), media: media('r03.jpg', 'The towers at night'), outputLabel: 'finish' },
    { id: 'ex-vz-o5', projectId: 'veranza', section: 'outputs', name: 'C03_Dawn_Mist_Finish.jpg', path: `${vz}\\Outputs\\C03_Dawn_Mist_Finish.jpg`, type: 'image', sizeBytes: 8.4 * MB, modifiedAt: c.d(2), media: media('r04.jpg', 'The towers at dawn with mist'), outputLabel: 'finish' },
    { id: 'ex-vz-o6', projectId: 'veranza', section: 'outputs', name: 'C01_Clay_Preview.jpg', path: `${vz}\\Outputs\\C01_Clay_Preview.jpg`, type: 'image', sizeBytes: 4.2 * MB, modifiedAt: c.d(3), media: media('r05.jpg', 'The towers as a white clay preview'), note: 'Clay preview' },
    { id: 'ex-vz-o7', projectId: 'veranza', section: 'outputs', name: 'Concept_Entrance_Sketch.jpg', path: `${vz}\\Outputs\\Concept_Entrance_Sketch.jpg`, type: 'image', sizeBytes: 3.6 * MB, modifiedAt: c.d(3), media: media('r06.jpg', 'The towers as a pencil sketch'), outputLabel: 'concept' },
    { id: 'ex-vz-o8', projectId: 'veranza', section: 'outputs', name: 'C01_Approach_Draft.mp4', path: `${vz}\\Outputs\\C01_Approach_Draft.mp4`, type: 'video', sizeBytes: 64 * MB, modifiedAt: c.d(6), media: null, outputLabel: 'scene-edit', note: '12 s draft at 1080p' },

    // Alder Court
    { id: 'ex-al-s1', projectId: 'alder', section: 'scenes', name: 'Alder_Court_Block_B_v07.max', path: `${al}\\Scenes\\Alder_Court_Block_B_v07.max`, type: 'max', sizeBytes: 1720 * MB, modifiedAt: c.h(2), media: null, isAttached: true },
    { id: 'ex-al-s2', projectId: 'alder', section: 'scenes', name: 'Alder_Court_Block_B_v06.max', path: `${al}\\Scenes\\Alder_Court_Block_B_v06.max`, type: 'max', sizeBytes: 1690 * MB, modifiedAt: c.d(6), media: null },
    { id: 'ex-al-r1', projectId: 'alder', section: 'references', name: 'Alder_Material_Board.pdf', path: `${al}\\References\\Alder_Material_Board.pdf`, type: 'pdf', sizeBytes: 11.2 * MB, modifiedAt: c.d(10), media: null },
    { id: 'ex-al-r2', projectId: 'alder', section: 'references', name: 'Alder_Ground_Floor.dwg', path: `${al}\\References\\Alder_Ground_Floor.dwg`, type: 'dwg', sizeBytes: 4.1 * MB, modifiedAt: c.d(18), media: null },
    { id: 'ex-al-o1', projectId: 'alder', section: 'outputs', name: 'C01_Pool_Day.jpg', path: `${al}\\Outputs\\C01_Pool_Day.jpg`, type: 'image', sizeBytes: 9.1 * MB, modifiedAt: c.d(2), media: media('r07.jpg', 'A villa with a pool, day'), outputLabel: 'scene-edit' },
    { id: 'ex-al-o2', projectId: 'alder', section: 'outputs', name: 'C01_Pool_Dusk_Finish.jpg', path: `${al}\\Outputs\\C01_Pool_Dusk_Finish.jpg`, type: 'image', sizeBytes: 8.7 * MB, modifiedAt: c.d(1), media: media('r08.jpg', 'The villa at dusk'), outputLabel: 'finish' },
    { id: 'ex-al-o3', projectId: 'alder', section: 'outputs', name: 'C03_Pool_Night.jpg', path: `${al}\\Outputs\\C03_Pool_Night.jpg`, type: 'image', sizeBytes: 8.3 * MB, modifiedAt: c.d(2), media: media('r09.jpg', 'The villa at night'), outputLabel: 'scene-edit' },

    // Birchfield House
    { id: 'ex-bf-s1', projectId: 'birchfield', section: 'scenes', name: 'Birchfield_House_v22.max', path: `${bf}\\Scenes\\Birchfield_House_v22.max`, type: 'max', sizeBytes: 1180 * MB, modifiedAt: c.d(1), media: null, isAttached: true },
    { id: 'ex-bf-r1', projectId: 'birchfield', section: 'references', name: 'Birchfield_Landscape_Plan.pdf', path: `${bf}\\References\\Birchfield_Landscape_Plan.pdf`, type: 'pdf', sizeBytes: 8.8 * MB, modifiedAt: c.d(15), media: null },
    { id: 'ex-bf-r2', projectId: 'birchfield', section: 'references', name: 'Shingle_Sample_Photo.jpg', path: `${bf}\\References\\Shingle_Sample_Photo.jpg`, type: 'image', sizeBytes: 2.9 * MB, modifiedAt: c.d(15), media: null },
    { id: 'ex-bf-o1', projectId: 'birchfield', section: 'outputs', name: 'C01_Lawn_Day.jpg', path: `${bf}\\Outputs\\C01_Lawn_Day.jpg`, type: 'image', sizeBytes: 9.4 * MB, modifiedAt: c.d(2), media: media('r10.jpg', 'A clubhouse in a landscape, day'), outputLabel: 'scene-edit' },
    { id: 'ex-bf-o2', projectId: 'birchfield', section: 'outputs', name: 'C02_Lawn_Dusk.jpg', path: `${bf}\\Outputs\\C02_Lawn_Dusk.jpg`, type: 'image', sizeBytes: 8.8 * MB, modifiedAt: c.d(1), media: media('r11.jpg', 'The clubhouse at dusk'), outputLabel: 'scene-edit' },

    // Cedar Row: a scene that is not attached yet, and two references
    { id: 'ex-cd-s1', projectId: 'cedar', section: 'scenes', name: 'Cedar_Row_Massing_v02.max', path: `${cd}\\Scenes\\Cedar_Row_Massing_v02.max`, type: 'max', sizeBytes: 210 * MB, modifiedAt: c.d(3), media: null, note: 'Open in 3ds Max, not attached' },
    { id: 'ex-cd-r1', projectId: 'cedar', section: 'references', name: 'Cedar_Row_Entrance_Sketch.jpg', path: `${cd}\\References\\Cedar_Row_Entrance_Sketch.jpg`, type: 'image', sizeBytes: 2.2 * MB, modifiedAt: c.d(3), media: media('r12.jpg', 'A clubhouse as a pencil sketch'), note: 'Hand sketch from the architect' },
    { id: 'ex-cd-r2', projectId: 'cedar', section: 'references', name: 'Cedar_Row_Brief.pdf', path: `${cd}\\References\\Cedar_Row_Brief.pdf`, type: 'pdf', sizeBytes: 1.6 * MB, modifiedAt: c.d(3), media: null },
  ];
}
