// The only source of the words for levels, settings, Roles, output labels, Source classes,
// request kinds, Change kinds and Change states, and of the other states the screens show
// (Change buttons, apply steps, shot status, Holding Folder checks). The words follow GLOSSARY.md.

import type {
  ChangeKind,
  ChangeState,
  DeliveryPack,
  DeskView,
  DrawingDifferenceState,
  DrawingRevision,
  FilmApp,
  FilmAppId,
  FindingGroup,
  FindingSeverity,
  FindingState,
  HistoryKind,
  RefusalCode,
  HoldingCheck,
  HoldingItem,
  IntakeItem,
  IntakeWorkKind,
  Level,
  LibraryFolder,
  MaxConnection,
  ModelId,
  OutputLabel,
  PathCheck,
  PictureSource,
  ProjectFolder,
  ProjectSetting,
  Proposal,
  ProposalKind,
  RecoveryPoint,
  RecoveryPointReason,
  RequestKind,
  ReviewHandoff,
  ReviewNoteState,
  ReviewTopic,
  RoleId,
  SceneCheckKind,
  SceneComparisonKind,
  ShotReviewNote,
  SceneDependency,
  SetupStepId,
  Shot,
  SourceClass,
  SourceDetail,
  StandardGroup,
  Theme,
  VantageState,
  WorkflowRunState,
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

/** The four steps a Free Script goes through, at the strictest setting. */
export const strictApplyStepLabels: readonly string[] = [
  'Taking a Recovery Point',
  'Applying in 3ds Max as one undo step',
  'Comparing the Locked Set before and after',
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
  'recovery-point': 'Recovery Point',
  delivery: 'Delivery',
  project: 'Project',
};

/** Labels for the refusal codes that name a ceiling the Guard itself holds. */
export const refusalCodeLabels: Partial<Record<RefusalCode, string>> = {
  'role-ceiling': "Above this Role's ceiling",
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

// ---------- 3ds Max, Recovery Points and studio standards ----------

export const maxConnectionLabels: Record<MaxConnection, string> = {
  connected: 'Connected',
  busy: 'Busy',
  'dialog-waiting': 'Dialog waiting',
  'not-responding': 'Not responding',
  'not-connected': 'Not connected',
};

/** Why a control that needs 3ds Max is disabled, by connection. */
export const maxNotFreeSentences: Record<Exclude<MaxConnection, 'connected'>, string> = {
  busy: '3ds Max is busy. Sthyra OS never interrupts it.',
  'dialog-waiting': 'A dialog is waiting in 3ds Max. Answer it there first.',
  'not-responding': '3ds Max is not responding.',
  'not-connected': '3ds Max is not connected.',
};

/** Why a control that needs the Attached Scene is disabled when the Project has none. */
export const NO_SCENE_SENTENCE = 'This Project has no Attached Scene.';

/** Why approving waits after 3ds Max went away and came back: the session has to be resumed first. */
export const SESSION_INTERRUPTED_SENTENCE = 'The session was interrupted. Resume it in the 3ds Max panel first.';

/** Why a control that asks for work is disabled in an archived Project (the Guard refuses `project-archived`). */
export const archivedSentence = (projectName: string) => `${projectName} is archived. Bring it back before asking for work in it.`;

/** The archived sentence for a Project that is archived, or null: for disabledReason on a control that asks for work. */
export const archivedReason = (project: { archived: boolean; name: string }): string | null =>
  project.archived ? archivedSentence(project.name) : null;

export const recoveryPointReasonLabels: Record<RecoveryPointReason, string> = {
  'session-start': 'Start of the session',
  'before-free-script': 'Before a Free Script',
  'before-extension-command': 'Before an Extension Command',
  'before-restore': 'Before a restore',
  'by-person': 'Taken by a person',
};

export const recoveryPointMethodLabels: Record<RecoveryPoint['method'], string> = {
  'file-copy': 'Copied from the saved file',
  'saved-from-max': 'Saved from 3ds Max',
};

export const standardGroupLabels: Record<StandardGroup, string> = {
  naming: 'Naming',
  layers: 'Layers',
  units: 'Units',
  gamma: 'Gamma',
  locations: 'Locations',
};

// ---------- the leaf areas (N5) ----------

export const proposalKindLabels: Record<ProposalKind, string> = {
  'lighting-match': 'Lighting match',
  camera: 'Camera',
  planting: 'Planting',
  component: 'Component',
};

export const proposalStateLabels: Record<Proposal['state'], string> = {
  open: 'Open',
  chosen: 'Chosen',
  dismissed: 'Dismissed',
};

export const sceneCheckKindLabels: Record<SceneCheckKind, string> = {
  health: 'Scene health',
  'pre-render': 'Pre-render',
  standards: 'Studio standards',
};

export const findingGroupLabels: Record<FindingGroup, string> = {
  'missing-files': 'Missing files',
  'broken-paths': 'Paths',
  'heavy-objects': 'Heavy objects',
  materials: 'Materials',
  'render-output': 'Render output',
  'render-elements': 'Render elements',
  lights: 'Lights',
  units: 'Units',
  naming: 'Naming',
  layers: 'Layers and unused objects',
  memory: 'Memory',
};

export const findingSeverityLabels: Record<FindingSeverity, string> = {
  problem: 'Problem',
  warning: 'Warning',
  note: 'Note',
};

export const findingStateLabels: Record<FindingState, string> = {
  open: 'Open',
  'fix-waiting': 'Fix waiting for approval',
  fixed: 'Fixed',
  ignored: 'Ignored',
};

export const dependencyTypeLabels: Record<SceneDependency['type'], string> = {
  texture: 'Texture',
  proxy: 'Proxy',
  'linked-scene': 'Linked scene',
  hdri: 'HDRI',
  ies: 'IES light',
  other: 'Other',
};

export const dependencyStateLabels: Record<SceneDependency['state'], string> = {
  found: 'Found',
  missing: 'Missing',
  'drive-offline': 'Drive offline',
};

export const drawingDifferenceStateLabels: Record<DrawingDifferenceState, string> = {
  open: 'Open',
  noted: 'Noted',
  handled: 'Handled',
};

export const sceneComparisonKindLabels: Record<SceneComparisonKind, string> = {
  added: 'Added',
  removed: 'Removed',
  moved: 'Moved',
  reshaped: 'Reshaped',
  material: 'Material',
  light: 'Light',
  'set-aside': 'Set aside',
};

export const intakeWorkKindLabels: Record<IntakeWorkKind, string> = {
  material: 'Material',
  lighting: 'Lighting',
  camera: 'Camera',
  asset: 'Asset',
  landscape: 'Landscape',
  modelling: 'Modelling',
  render: 'Render',
  other: 'Not sorted',
};

export const intakeItemStateLabels: Record<IntakeItem['state'], string> = {
  proposed: 'Proposed',
  accepted: 'Accepted',
  skipped: 'Skipped',
};

export const reviewTopicLabels: Record<ReviewTopic, string> = {
  exposure: 'Exposure',
  'colour-temperature': 'Colour temperature',
  material: 'Material',
  'standing-rule': 'Standing Rule',
  composition: 'Composition',
};

export const reviewNoteStateLabels: Record<ReviewNoteState, string> = {
  open: 'Open',
  agreed: 'Agreed',
  dismissed: 'Dismissed',
};

export const vantageLinkLabels: Record<VantageState['liveLink'], string> = {
  'not-started': 'Live link not started',
  started: 'Live link started',
};

export const pictureSourceKindLabels: Record<PictureSource['kind'], string> = {
  render: 'Render',
  'viewport-grab': 'Viewport grab',
};

export const filmAppLabels: Record<FilmAppId, string> = {
  'render-to-film': 'Render to Film',
  maxfarm: 'MaxFarm',
  plate: 'PLATE',
  staffage: 'STAFFAGE',
};

export const filmAppStateLabels: Record<FilmApp['state'], string> = {
  found: 'Found on this workstation',
  'not-found': 'Not found on this workstation',
};

export const pathFindingKindLabels: Record<PathCheck['findings'][number]['kind'], string> = {
  clipping: 'Clipping',
  'speed-spike': 'Speed spike',
  'frame-range': 'Frame range',
  'flicker-risk': 'Flicker risk',
};

export const pathFindingWeightLabels: Record<PathCheck['findings'][number]['weight'], string> = {
  problem: 'Problem',
  warning: 'Warning',
};

export const sourceFetchLabels: Record<SourceDetail['fetches'], string> = {
  'by-itself': 'Sthyra OS searches and downloads by itself',
  'one-at-a-time': 'One asset at a time, with the artist present',
  'by-a-person': 'A person downloads; Sthyra OS files it',
};

export const holdingOriginLabels: Record<HoldingItem['origin'], string> = {
  'by-itself': 'Downloaded by Sthyra OS',
  'one-at-a-time': 'One at a time, with the artist present',
  'by-hand': 'Filed by hand',
  'pasted-link': 'From a pasted link',
};

export const folderStorageLabels: Record<LibraryFolder['storage'], string> = {
  workstation: 'This workstation',
  nas: 'Studio NAS',
  'external-drive': 'External drive',
};

export const libraryFolderStateLabels: Record<LibraryFolder['state'], string> = {
  indexed: 'Indexed',
  indexing: 'Indexing',
  'drive-offline': 'Drive offline',
};

export const workflowRunStateLabels: Record<WorkflowRunState, string> = {
  running: 'Running',
  'waiting-approval': 'Waiting for your decision',
  'waiting-quote': 'Waiting for a Quote',
  done: 'Done',
  stopped: 'Stopped',
  failed: 'Failed',
};

export const setupStepLabels: Record<SetupStepId, string> = {
  seat: 'Name this Seat',
  guard: 'Start the Guard',
  max: 'Find 3ds Max',
  key: 'Add a key',
  folders: 'Link folders',
  defaults: 'Choose the defaults',
};

export const projectFolderStateLabels: Record<ProjectFolder['state'], string> = {
  online: 'Online',
  'drive-offline': 'Drive offline',
};

export const deadlineStateLabels: Record<DeskView['deadlines'][number]['state'], string> = {
  ahead: 'Ahead',
  'due-soon': 'Due soon',
  late: 'Late',
  done: 'Done',
};

export const deskTaskStateLabels: Record<DeskView['tasks'][number]['state'], string> = {
  'to-do': 'To do',
  doing: 'Doing',
  done: 'Done',
};

export const licenceFlagLabels: Record<DeliveryPack['licenceReport'][number]['flag'], string> = {
  ok: 'Licence Note complete',
  'source-unknown': 'Source unknown',
  'generated-asset': 'Generated Asset',
};

export const sceneFileStateLabels: Record<DeliveryPack['sceneFiles'][number]['state'], string> = {
  gathered: 'Gathered',
  missing: 'Missing',
  'drive-offline': 'Drive offline',
};

export const reviewHandoffStateLabels: Record<ReviewHandoff['state'], string> = {
  sent: 'Sent',
  'comments-in': 'Comments in',
  closed: 'Closed',
};

export const drawingRevisionStateLabels: Record<DrawingRevision['state'], string> = {
  compared: 'Compared',
  'waits-for-probe': 'Waits for the workstation test',
};

export const reviewNoteWeightLabels: Record<ShotReviewNote['weight'], string> = {
  note: 'Note',
  'worth-a-look': 'Worth a look',
};
