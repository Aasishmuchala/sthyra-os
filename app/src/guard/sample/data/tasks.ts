// Seeded Tasks.

import type { TaskItem } from '../../types';
import type { Clock } from './clock';

export function seedTasks(c: Clock): TaskItem[] {
  return [
    // Trifecta Veranza: 8, every state present
    { id: 'task-0301', projectId: 'veranza', title: 'Scene health check', role: 'technical', state: 'running', progress: 0.62, startedAt: c.min(6), detail: 'Checking 4,812 objects for missing files and overlapping faces', link: null },
    { id: 'task-0302', projectId: 'veranza', title: 'Index new references', role: null, state: 'running', progress: null, startedAt: c.min(3), detail: 'Two new files in References', link: null },
    { id: 'task-0303', projectId: 'veranza', title: 'Assign Travertine_Veranza_01', role: 'material', state: 'waiting', progress: null, startedAt: c.min(12), detail: 'Waiting for your decision', link: { kind: 'change', id: 'chg-0147' } },
    { id: 'task-0304', projectId: 'veranza', title: 'Read the selection and its materials', role: 'coordinator', state: 'done', progress: 1, startedAt: c.min(39), finishedAt: c.min(39), link: null },
    { id: 'task-0305', projectId: 'veranza', title: 'Build Travertine_Veranza_01 with MatForge', role: 'material', state: 'done', progress: 1, startedAt: c.min(36), finishedAt: c.min(14), link: null },
    { id: 'task-0306', projectId: 'veranza', title: 'Region render of the west facade', role: 'rendering', state: 'done', progress: 1, startedAt: c.min(14), finishedAt: c.min(12), link: null },
    { id: 'task-0307', projectId: 'veranza', title: 'Sync shot book from Sthyra Desk', role: null, state: 'done', progress: 1, startedAt: c.h(1), finishedAt: c.h(1), link: null },
    { id: 'task-0308', projectId: 'veranza', title: 'Relink 3 missing textures', role: 'technical', state: 'failed', progress: null, startedAt: c.h(4), finishedAt: c.h(4), error: 'Two of the three files are not in the Project folder.', link: null },

    // Alder Court
    { id: 'task-0201', projectId: 'alder', title: 'Assign Oak_Slat_Natural', role: 'material', state: 'done', progress: 1, startedAt: c.h(2.2), finishedAt: c.h(2.1), detail: 'Waiting for Keep or Reverse', link: { kind: 'change', id: 'chg-0061' } },
    { id: 'task-0202', projectId: 'alder', title: 'Render camera C02 in 3ds Max', role: 'rendering', state: 'running', progress: 0.41, startedAt: c.min(25), link: null },
    { id: 'task-0203', projectId: 'alder', title: 'Summarise client notes from Sthyra Desk', role: 'coordinator', state: 'waiting', progress: null, startedAt: c.min(25), detail: 'Waits until Max is free', link: null },

    // Birchfield House
    { id: 'task-0401', projectId: 'birchfield', title: 'Read which cameras see Terrace_Deck', role: 'coordinator', state: 'done', progress: 1, startedAt: c.d(1), finishedAt: c.d(1), link: null },
    { id: 'task-0402', projectId: 'birchfield', title: 'Check the Locked Set fingerprints', role: 'technical', state: 'failed', progress: null, startedAt: c.d(1), finishedAt: c.d(1), error: 'Chimney_Stack differs from its fingerprint. A person should look before anything else changes.', link: null },
  ];
}

/** Which seeded task follows which Change. */
export function seedTaskChange(): Record<string, string> {
  return { 'task-0303': 'chg-0147', 'task-0201': 'chg-0061' };
}
