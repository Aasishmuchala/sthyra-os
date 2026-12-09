// Render jobs and the Pool.

import type { PoolWorkstation, RenderJob } from '../../types';
import { media, type Clock } from './clock';

export function seedRenderJobs(c: Clock): RenderJob[] {
  const job = (j: Partial<RenderJob> & Pick<RenderJob, 'id' | 'projectId' | 'camera' | 'state'>): RenderJob => ({
    sceneFileName: 'Veranza_Tower_A_v14.max',
    resolution: '5120 × 2880',
    progress: 0,
    workstationId: null,
    submittedBy: 'Meera',
    submittedAt: c.h(3),
    etaMinutes: null,
    memoryNeedGb: 96,
    attempts: 1,
    failure: null,
    output: null,
    ...j,
  });
  return [
    job({ id: 'job-0441', projectId: 'veranza', camera: 'C03', state: 'rendering', progress: 0.64, workstationId: 'ws-02', submittedAt: c.h(2), etaMinutes: 18, memoryNeedGb: 110 }),
    job({ id: 'job-0442', projectId: 'veranza', camera: 'C09', state: 'rendering', progress: 0.21, workstationId: 'ws-03', submittedAt: c.h(1), etaMinutes: 51, memoryNeedGb: 140, submittedBy: 'Dev' }),
    job({ id: 'job-0443', projectId: 'veranza', camera: 'C04', state: 'queued', submittedAt: c.min(50), memoryNeedGb: 120 }),
    job({ id: 'job-0444', projectId: 'veranza', camera: 'C06', state: 'queued', submittedAt: c.min(45), sceneFileName: 'Veranza_Tower_A_v14.max', submittedBy: 'Dev' }),
    job({ id: 'job-0445', projectId: 'veranza', camera: 'C10', state: 'queued', submittedAt: c.min(30) }),
    job({ id: 'job-0436', projectId: 'veranza', camera: 'C01', state: 'done', progress: 1, workstationId: 'ws-04', submittedAt: c.h(9), output: media('r01.jpg', 'Camera C01, day') }),
    job({ id: 'job-0437', projectId: 'veranza', camera: 'C02', state: 'done', progress: 1, workstationId: 'ws-06', submittedAt: c.d(1), output: media('r02.jpg', 'Camera C02, dusk') }),
    job({ id: 'job-0438', projectId: 'veranza', camera: 'C08', state: 'done', progress: 1, workstationId: 'ws-03', submittedAt: c.d(5), sceneFileName: 'Veranza_Tower_A_v13.max', output: media('r03.jpg', 'Camera C08, night'), submittedBy: 'Dev' }),
    job({ id: 'job-0439', projectId: 'veranza', camera: 'C07', state: 'failed', progress: 0.37, workstationId: 'ws-04', submittedAt: c.h(5), memoryNeedGb: 160, attempts: 2, failure: 'Out of memory on WS-04 at 37%. This camera needs about 160 GB; WS-04 has 128 GB.' }),

    job({ id: 'job-0212', projectId: 'alder', camera: 'C01', state: 'done', progress: 1, workstationId: 'ws-06', sceneFileName: 'Alder_Court_Block_B_v07.max', resolution: '4096 × 2304', submittedBy: 'Dev', submittedAt: c.d(2), output: media('r07.jpg', 'Camera C01, day') }),
    job({ id: 'job-0213', projectId: 'alder', camera: 'C03', state: 'queued', sceneFileName: 'Alder_Court_Block_B_v07.max', resolution: '4096 × 2304', submittedBy: 'Dev', submittedAt: c.min(20), memoryNeedGb: 72 }),

    job({ id: 'job-0318', projectId: 'birchfield', camera: 'C02', state: 'done', progress: 1, workstationId: 'ws-04', sceneFileName: 'Birchfield_House_v22.max', resolution: '4096 × 2304', submittedBy: 'Anika', submittedAt: c.d(1), output: media('r11.jpg', 'Camera C02, dusk'), memoryNeedGb: 64 }),
  ];
}

export function seedPool(): PoolWorkstation[] {
  return [
    { id: 'ws-01', name: 'WS-01', artist: 'Meera', state: 'taken-back', memoryGb: 256, memoryUsedGb: 142, gpu: 'RTX 6000 Ada, 48 GB', currentJobId: null, note: 'Meera is working on Trifecta Veranza' },
    { id: 'ws-02', name: 'WS-02', artist: 'Dev', state: 'rendering', memoryGb: 256, memoryUsedGb: 188, gpu: 'RTX 6000 Ada, 48 GB', currentJobId: 'job-0441', note: null },
    { id: 'ws-03', name: 'WS-03', artist: 'Anika', state: 'rendering', memoryGb: 512, memoryUsedGb: 301, gpu: '2 × RTX 6000 Ada, 96 GB', currentJobId: 'job-0442', note: null },
    { id: 'ws-04', name: 'WS-04', artist: 'Spare workstation', state: 'free', memoryGb: 128, memoryUsedGb: null, gpu: 'RTX 5000 Ada, 32 GB', currentJobId: null, note: null },
    { id: 'ws-05', name: 'WS-05', artist: 'Spare workstation', state: 'offline', memoryGb: 128, memoryUsedGb: null, gpu: 'RTX 5000 Ada, 32 GB', currentJobId: null, note: 'Switched off for a driver update' },
    { id: 'ws-06', name: 'WS-06', artist: 'Review room', state: 'free', memoryGb: 384, memoryUsedGb: null, gpu: 'RTX 6000 Ada, 48 GB', currentJobId: null, note: null },
  ];
}
