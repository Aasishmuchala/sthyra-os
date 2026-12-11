// "Is 3ds Max free for this Project, and if not, why": one answer for every control that reads or changes the
// Attached Scene. The reason is the sentence a disabled control gives (plan N8).

import type { MaxStatus, Project } from '../guard/types';
import { useGuardQuery } from '../guard/react';
import { NO_SCENE_SENTENCE, archivedSentence, maxNotFreeSentences } from '../guard/labels';

export interface MaxFree {
  /** Null when 3ds Max is free; the reason otherwise. Undefined while the status loads. */
  blocked: string | null | undefined;
  status: MaxStatus | null | undefined;
}

export function useMaxFree(project: Project): MaxFree {
  const hasScene = project.attachedScene !== null;
  const status = useGuardQuery((g) => (hasScene ? g.max.status(project.id) : Promise.resolve(null)), [project.id, hasScene], ['max']);
  if (project.archived) return { blocked: archivedSentence(project.name), status: status.data };
  if (!hasScene) return { blocked: NO_SCENE_SENTENCE, status: null };
  if (status.data === undefined) {
    return { blocked: status.state === 'error' ? maxNotFreeSentences['not-connected'] : undefined, status: undefined };
  }
  const connection = status.data?.connection ?? 'not-connected';
  return { blocked: connection === 'connected' ? null : maxNotFreeSentences[connection], status: status.data };
}

/** Only the reason: null when 3ds Max is free, undefined while the status loads. */
export function useMaxBlocked(project: Project): string | null | undefined {
  return useMaxFree(project).blocked;
}

/** While the status loads a control waits, quietly: disabled, with no reason shown yet. */
export const maxWaiting = (blocked: string | null | undefined) => blocked === undefined;
