// Seeded Recovery Points, oldest first. Today's Veranza session starts after every seeded applied Change.

import type { RecoveryPoint } from '../../types';
import type { Clock } from './clock';

const MB = 1024 * 1024;
const P = 'P:\\Projects\\2026';

export function seedRecoveryPoints(c: Clock): RecoveryPoint[] {
  const vz = `${P}\\Trifecta Veranza\\Scenes\\_sthyra_recovery`;
  return [
    {
      id: 'rp-0071',
      projectId: 'veranza',
      sceneFileName: 'Veranza_Tower_A_v14.max',
      fileName: 'Veranza_Tower_A_v14_recovery_07.max',
      folder: vz,
      takenAt: c.h(120.05),
      takenBy: 'Meera',
      sizeBytes: 2858 * MB,
      changeId: 'chg-0128',
      reason: 'before-free-script',
      method: 'saved-from-max',
    },
    {
      id: 'rp-0072',
      projectId: 'veranza',
      sceneFileName: 'Veranza_Tower_A_v14.max',
      fileName: 'Veranza_Tower_A_v14_recovery_08.max',
      folder: vz,
      takenAt: c.h(21),
      takenBy: 'Dev',
      sizeBytes: 2859 * MB,
      changeId: null,
      reason: 'session-start',
      method: 'file-copy',
    },
    {
      id: 'rp-0021',
      projectId: 'alder',
      sceneFileName: 'Alder_Court_Block_B_v07.max',
      fileName: 'Alder_Court_Block_B_v07_recovery_04.max',
      folder: `${P}\\Alder Court\\Scenes\\_sthyra_recovery`,
      takenAt: c.h(3),
      takenBy: 'Dev',
      sizeBytes: 1720 * MB,
      changeId: null,
      reason: 'session-start',
      method: 'file-copy',
    },
    {
      id: 'rp-0031',
      projectId: 'birchfield',
      sceneFileName: 'Birchfield_House_v22.max',
      fileName: 'Birchfield_House_v22_recovery_02.max',
      folder: `${P}\\Birchfield House\\Scenes\\_sthyra_recovery`,
      takenAt: c.h(3),
      takenBy: 'Anika',
      sizeBytes: 1180 * MB,
      changeId: null,
      reason: 'session-start',
      method: 'file-copy',
    },
    {
      id: 'rp-0073',
      projectId: 'veranza',
      sceneFileName: 'Veranza_Tower_A_v14.max',
      fileName: 'Veranza_Tower_A_v14_recovery_09.max',
      folder: vz,
      takenAt: c.min(45),
      takenBy: 'Meera',
      sizeBytes: 2860 * MB,
      changeId: null,
      reason: 'session-start',
      method: 'file-copy',
    },
  ];
}
