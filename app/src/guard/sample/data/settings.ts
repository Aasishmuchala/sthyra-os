// Keys (never a value of any kind) and the Roles from architecture section 7.

import type { KeyEntry, RoleSetting } from '../../types';
import type { Clock } from './clock';

export function seedKeys(c: Clock): KeyEntry[] {
  return [
    { id: 'key-anthropic', name: 'Anthropic', storage: 'windows-credential-store', present: true, lastUsedAt: c.min(12) },
    { id: 'key-higgsfield', name: 'Higgsfield', storage: 'windows-credential-store', present: true, lastUsedAt: c.min(36) },
    { id: 'key-runway', name: 'Runway', storage: 'windows-credential-store', present: false, lastUsedAt: null },
    { id: 'key-sketchfab', name: 'Sketchfab', storage: 'windows-credential-store', present: true, lastUsedAt: c.d(25) },
  ];
}

export function seedRoles(): RoleSetting[] {
  return [
    { role: 'coordinator', ceiling: 'Look', arrivesAtStage: 1, model: 'opus' },
    { role: 'material', ceiling: 'Change, materials only', arrivesAtStage: 1, model: 'sonnet' },
    { role: 'technical', ceiling: 'Look, later Change for path fixes', arrivesAtStage: 1, model: 'sonnet' },
    { role: 'creative-director', ceiling: 'Look', arrivesAtStage: 5, model: 'opus' },
    { role: 'lighting', ceiling: 'Change, lights only', arrivesAtStage: 5, model: 'sonnet' },
    { role: 'asset', ceiling: 'Add', arrivesAtStage: 7, model: 'sonnet' },
    { role: 'rendering', ceiling: 'Look, plus job submission', arrivesAtStage: 8, model: 'sonnet' },
    { role: 'visualisation', ceiling: 'No scene access', arrivesAtStage: 9, model: 'sonnet' },
    { role: 'landscape', ceiling: 'Add', arrivesAtStage: 10, model: 'sonnet' },
    { role: 'modelling', ceiling: 'Add, later Change', arrivesAtStage: 10, model: 'sonnet' },
  ];
}
