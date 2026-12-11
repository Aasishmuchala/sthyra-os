// Addresses the Max panel, Tasks and the Explorer link to (section N1 of the plan). Nothing else is invented here.

import type { SceneCheckKind, TaskLink } from '../../../../guard/types';

const CHECK_KINDS: SceneCheckKind[] = ['pre-render', 'standards', 'health'];

/** A Recovery Point is always offered through the restore dialog on Scene. */
export function recoveryPointAddress(projectId: string, recoveryPointId: string | null): string {
  return recoveryPointId
    ? `/projects/${projectId}/scene?view=recovery&restore=${encodeURIComponent(recoveryPointId)}`
    : `/projects/${projectId}/scene?view=recovery`;
}

export function attachAddress(projectId: string): string {
  return `/projects/${projectId}/chat?max=attach`;
}

export function filesAddress(projectId: string): string {
  return `/projects/${projectId}/scene?view=files`;
}

/** Where a Task leads: a Change in Chat's sheet, a render job, a scene check, or a Workflow run. */
export function taskAddress(projectId: string, link: TaskLink): string {
  const id = encodeURIComponent(link.id);
  switch (link.kind) {
    case 'change':
      return `/projects/${projectId}/chat?change=${id}`;
    case 'render-job':
      return `/projects/${projectId}/render?job=${id}`;
    case 'scene-check': {
      // A check is addressed by its kind; the id names it (for example "chk-…-pre-render").
      const kind = CHECK_KINDS.find((k) => link.id === k || link.id.includes(k)) ?? 'health';
      return kind === 'health' ? `/projects/${projectId}/scene` : `/projects/${projectId}/scene?check=${kind}`;
    }
    case 'workflow-run':
      return `/workflows?run=${id}`;
    default:
      return `/projects/${projectId}/chat`;
  }
}

/** What following a Task's link opens, for its tooltip and screen readers. */
export const taskLinkTargets: Record<TaskLink['kind'], string> = {
  change: 'Opens the Change',
  'render-job': 'Opens the render job',
  'scene-check': 'Opens the scene check',
  'workflow-run': 'Opens the Workflow run',
};
