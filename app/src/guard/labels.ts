// The only source of the words for levels, settings, Roles, output labels, Source classes,
// request kinds, Change kinds and Change states, and of the other states the screens show
// (Change buttons, apply steps, shot status, Holding Folder checks). The words follow GLOSSARY.md.

import type {
  ChangeKind,
  ChangeState,
  HistoryKind,
  HoldingCheck,
  HoldingItem,
  Level,
  ModelId,
  OutputLabel,
  ProjectSetting,
  RequestKind,
  RoleId,
  Shot,
  SourceClass,
  Theme,
} from './types';

export const levelLabels: Record<Level, string> = {
  look: 'Look',
  add: 'Add',
  change: 'Change',
};

export const settingLabels: Record<ProjectSetting, string> = {
  'cloud-allowed': 'Cloud Allowed',
  nda: 'NDA',
};

/** One plain sentence per Project setting, for choices and explanations. */
export const settingSentences: Record<ProjectSetting, string> = {
  'cloud-allowed': 'Scene data, drawings and renders may be sent to outside AI services.',
  nda: 'Only text about the scene leaves the studio. Pictures are withheld from the AI, and outside Connectors are unavailable.',
};

export const outputLabels: Record<OutputLabel, string> = {
  'scene-edit': 'Scene Edit',
  finish: 'Finish',
  concept: 'Concept',
};

export const sourceClassLabels: Record<SourceClass, string> = {
  open: 'Open',
  account: 'Account',
  'by-hand': 'By Hand',
};

export const roleLabels: Record<RoleId, string> = {
  coordinator: 'Coordinator',
  material: 'Material',
  technical: 'Technical',
  'creative-director': 'Creative Director',
  lighting: 'Lighting',
  asset: 'Asset',
  rendering: 'Rendering',
  visualisation: 'Visualisation',
  landscape: 'Landscape',
  modelling: 'Modelling',
};

/** In the order the Roles are listed everywhere. */
export const roleOrder: RoleId[] = [
  'coordinator',
  'material',
  'technical',
  'creative-director',
  'lighting',
  'asset',
  'rendering',
  'visualisation',
  'landscape',
  'modelling',
];

export const requestKindLabels: Record<RequestKind, string> = {
  'typed-action': 'Typed Action',
  'extension-command': 'Extension Command',
  'free-script': 'Free Script',
};

export const changeKindLabels: Record<ChangeKind, string> = {
  'assign-material': 'Material assigned',
  'set-property': 'Value changed',
  transform: 'Moved, turned or scaled',
  reshape: 'Shape changed',
  'set-aside': 'Set Aside',
  'relink-paths': 'File paths relinked',
  'render-settings': 'Render settings changed',
  'free-script': 'Free Script',
};

export const changeStateLabels: Record<ChangeState, string> = {
  'awaiting-approval': 'Waiting for a decision',
  rejected: 'Rejected',
  applying: 'Applying',
  'awaiting-verdict': 'Keep or Reverse?',
  kept: 'Kept',
  reversed: 'Reversed',
};

/** The button a Change card shows for each state (C13; "Show progress" while it applies). */
export const changeActionLabels: Record<ChangeState, string> = {
  'awaiting-approval': 'Review and decide',
  applying: 'Show progress',
  'awaiting-verdict': 'Open comparison',
  kept: 'View Change Record',
  reversed: 'View Change Record',
  rejected: 'View Change Record',
};

/** The three apply steps of an approved Change, in order, as the Guard reports them in `applyProgress`. */
export const applyStepLabels: readonly string[] = [
  'Applying in 3ds Max as one undo step',
  'Writing the Change Record',
  'Rendering the after region',
];

export const shotStatusLabels: Record<Shot['status'], string> = {
  draft: 'Draft',
  sent: 'Sent to client',
  approved: 'Approved',
};

export const holdingStateLabels: Record<HoldingItem['state'], string> = {
  checking: 'Checking',
  passed: 'Every check passed',
  failed: 'A check failed',
};

export const holdingCheckStateLabels: Record<HoldingCheck['state'], string> = {
  passed: 'Passed',
  failed: 'Failed',
  running: 'Checking',
  waiting: 'Waiting',
  'not-needed': 'Not needed',
};

export const historyKindLabels: Record<HistoryKind, string> = {
  request: 'Request',
  refusal: 'Refusal',
  quote: 'Quote',
  spend: 'Spend',
  approval: 'Approval',
  rejection: 'Rejection',
  'change-record': 'Change Record',
  kept: 'Kept',
  reversed: 'Reversed',
  'standing-approval': 'Standing Approval',
  rule: 'Standing Rule',
  'locked-set': 'Locked Set',
  session: 'Session',
};

export const modelLabels: Record<ModelId, string> = {
  fable: 'Claude Fable',
  opus: 'Claude Opus',
  sonnet: 'Claude Sonnet',
};

export const themeLabels: Record<Theme, string> = {
  light: 'Light',
  dark: 'Dark',
};

export const levelLabel = (level: Level) => levelLabels[level];
export const settingLabel = (setting: ProjectSetting) => settingLabels[setting];
export const outputLabel = (label: OutputLabel) => outputLabels[label];
export const sourceClassLabel = (sourceClass: SourceClass) => sourceClassLabels[sourceClass];
export const roleLabel = (role: RoleId) => roleLabels[role];
export const requestKindLabel = (kind: RequestKind) => requestKindLabels[kind];
export const changeKindLabel = (kind: ChangeKind) => changeKindLabels[kind];
export const changeStateLabel = (state: ChangeState) => changeStateLabels[state];
export const historyKindLabel = (kind: HistoryKind) => historyKindLabels[kind];
