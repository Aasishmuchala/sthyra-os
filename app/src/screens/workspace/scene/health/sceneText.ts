// The words of the Scene tab's Health, Files and Drawings views. The label maps come from guard/labels.ts.

import type {
  DrawingDifferenceState,
  DrawingRevision,
  FindingGroup,
  FindingSeverity,
  FindingState,
  SceneCheckKind,
  SceneDependency,
} from '../../../../guard/types';
import {
  dependencyStateLabels as labelsDependencyStates,
  dependencyTypeLabels as labelsDependencyTypes,
  drawingDifferenceStateLabels,
  drawingRevisionStateLabels,
  findingGroupLabels as labelsFindingGroups,
  findingSeverityLabels,
  findingStateLabels as labelsFindingStates,
  sceneCheckKindLabels,
} from '../../../../guard/labels';

export const checkKindLabels: Record<SceneCheckKind, string> = sceneCheckKindLabels;

/** What each check reads, for the line under a check that has not run. */
export const checkKindReads: Record<SceneCheckKind, string> = {
  health: 'missing files, broken paths, heavy objects, materials, unused objects, memory and lights',
  'pre-render': 'the output folder, render elements, missing files, memory and lights before a render',
  standards: "the studio standards switched on in Settings: naming, layers, units, gamma and where files live",
};

/** In the order groups are listed. */
export const findingGroupOrder: FindingGroup[] = [
  'missing-files',
  'broken-paths',
  'render-output',
  'render-elements',
  'heavy-objects',
  'materials',
  'layers',
  'naming',
  'units',
  'lights',
  'memory',
];

export const findingGroupLabels: Record<FindingGroup, string> = labelsFindingGroups;

export const severityLabels: Record<FindingSeverity, string> = findingSeverityLabels;

export const severityTones: Record<FindingSeverity, 'danger' | 'warning' | 'neutral'> = {
  problem: 'danger',
  warning: 'warning',
  note: 'neutral',
};

export const findingStateLabels: Record<FindingState, string> = labelsFindingStates;

export const dependencyTypeLabels: Record<SceneDependency['type'], string> = labelsDependencyTypes;

export const dependencyStateLabels: Record<SceneDependency['state'], string> = labelsDependencyStates;

export const drawingStateLabels: Record<DrawingRevision['state'], string> = drawingRevisionStateLabels;

export const differenceStateLabels: Record<DrawingDifferenceState, string> = drawingDifferenceStateLabels;

/** N8 g3. */
export const DRAWINGS_SENTENCE =
  'Drawing revision intake waits on a one-day test of scripted DWG import on the workstation. Nothing in the model changes until you decide.';

export const CHECK_LEAD = 'A check only reads the scene. Each fix is a Change you approve.';
export const RELINK_LEAD = 'Relinking is a Change and can be reversed.';

/** "A, B, C" and how many more. */
export function firstNames(names: string[], shown = 3): { names: string; more: number } {
  return { names: names.slice(0, shown).join(', '), more: Math.max(0, names.length - shown) };
}
