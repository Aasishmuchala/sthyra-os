// Fixed words for a Library item: its sheet, using it in a scene, and search by one's own picture.

import type { Project } from '../../../guard/types';

/** N8-p1. */
export const PICTURE_SEARCH_LINE = 'Matching happens on this workstation. Nothing is sent out, so it works on NDA Projects.';

export const OWN_PICTURE_LINE = "On sample data only the file's name is used; the picture itself is not read.";

export const GENERATED_LINE = 'Made by an AI service. Allowed only as background filler until an artist promotes it.';

export const PROMOTED_LINE = 'Made by an AI service. An artist promoted it, so it may be placed in the foreground.';

export const PROMOTE_CONFIRM = 'It may then be placed in the foreground.';

export const NOTE_ONCE_LINE = 'A Licence Note is written once. Check it before you save.';

export const PLACED_LINE = 'Placed on the layer Sthyra_Assets. Nothing that existed was altered.';

export const NOTHING_MISSING = 'Nothing is missing.';

/** Why a Project cannot be chosen for "Use in a scene", or null when it can. */
export function cannotUseReason(project: Project): string | null {
  if (project.archived) return `${project.name} is archived.`;
  if (!project.attachedScene) return `${project.name} has no Attached Scene.`;
  return null;
}

export function selectionText(count: number, names: string[]): string {
  if (count === 0) return 'Nothing is selected.';
  const shown = names.slice(0, 3).join(', ');
  const more = count > 3 ? ` and ${count - 3} more` : '';
  return `${count === 1 ? '1 object' : `${count} objects`} selected: ${shown}${more}.`;
}
