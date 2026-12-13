// The Guard's data shapes. Every timestamp is an ISO string; every amount of money is integer cents.

export type Level = 'look' | 'add' | 'change';
export type ProjectSetting = 'cloud-allowed' | 'nda';
export type RoleId =
  | 'coordinator'
  | 'material'
  | 'technical'
  | 'creative-director'
  | 'lighting'
  | 'asset'
  | 'rendering'
  | 'visualisation'
  | 'landscape'
  | 'modelling';
export type OutputLabel = 'scene-edit' | 'finish' | 'concept';
export type SourceClass = 'open' | 'account' | 'by-hand';
export type RequestKind = 'typed-action' | 'extension-command' | 'free-script';
export type ChangeKind =
  | 'assign-material'
  | 'set-property'
  | 'transform'
  | 'reshape'
  | 'set-aside'
  | 'relink-paths'
  | 'render-settings'
  | 'free-script';
export type ChangeState = 'awaiting-approval' | 'rejected' | 'applying' | 'awaiting-verdict' | 'kept' | 'reversed';
export type HistoryKind =
  | 'request'
  | 'refusal'
  | 'quote'
  | 'spend'
  | 'approval'
  | 'rejection'
  | 'change-record'
  | 'kept'
  | 'reversed'
  | 'standing-approval'
  | 'rule'
  | 'locked-set'
  | 'session'
  | 'recovery-point'
  | 'delivery'
  | 'project';
export type RefusalCode =
  | 'locked-set'
  | 'nda'
  | 'cap-exceeded'
  | 'no-attached-scene'
  | 'unknown-action'
  | 'unknown-command'
  | 'extension-off'
  | 'unknown-object'
  | 'unknown-property'
  | 'invalid-amount'
  | 'unknown-connector'
  | 'connector-unavailable'
  | 'max-busy'
  | 'max-dialog'
  | 'max-not-responding'
  | 'max-not-connected'
  | 'project-archived'
  | 'finish-needs-render'
  | 'role-ceiling';
export type Topic =
  | 'projects'
  | 'max'
  | 'explorer'
  | 'tasks'
  | 'conversation'
  | 'changes'
  | 'session'
  | 'history'
  | 'rules'
  | 'locked-set'
  | 'shots'
  | 'pictures'
  | 'render'
  | 'library'
  | 'hub'
  | 'settings'
  | 'recovery'
  | 'scene'
  | 'workflows'
  | 'film'
  | 'delivery'
  | 'setup';
export type Theme = 'light' | 'dark';
export type ModelId = 'fable' | 'opus' | 'sonnet';

export interface MediaRef {
  src: string;
  alt: string;
}

export interface Person {
  seatId: string;
  name: string;
}

export interface Seat {
  id: string;
  person: Person;
  workstation: string;
  current: boolean;
  lastActiveAt: string;
}

export interface AttachedScene {
  fileName: string;
  path: string;
  maxVersion: string;
  renderer: string;
}

export interface Project {
  id: string;
  name: string;
  setting: ProjectSetting;
  folder: string;
  attachedScene: AttachedScene | null;
  objectCount: number | null;
  lockedSetCount: number;
  capCents: number;
  spendCents: number;
  lastActivityAt: string;
  lastActivityText: string;
  cover: MediaRef | null;
  archived: boolean;
  archivedAt: string | null;
  folderState: 'online' | 'offline';
}

export interface SpendSummary {
  projectId: string;
  capCents: number;
  spendCents: number;
  status: 'ok' | 'warning' | 'at-cap';
  percent: number;
  lines: { label: string; cents: number }[];
}

export interface NewProjectInput {
  name: string;
  setting: ProjectSetting;
  capCents: number;
  folder: string;
}

export interface SampleFolder {
  path: string;
  label: string;
}

export interface FolderScan {
  folder: string;
  suggestedName: string;
  scenes: string[];
  references: string[];
  outputs: string[];
  proposedLockedSet: { count: number; examples: string[] } | null;
  unknownSourceAssets: number;
}

export interface BringInInput {
  folder: string;
  name: string;
  setting: ProjectSetting;
}

export type MaxConnection = 'connected' | 'busy' | 'dialog-waiting' | 'not-responding' | 'not-connected';
export type MaxInstanceState = 'connected' | 'busy' | 'dialog-waiting' | 'not-responding';

/** Another Seat has this scene open. A note, never a lock this Seat can override. */
export interface SceneLock {
  person: Person;
  workstation: string;
  since: string;
}

/** One 3ds Max window on this workstation. */
export interface MaxInstance {
  id: string;
  maxVersion: string;
  fileName: string | null;
  path: string | null;
  state: MaxInstanceState;
  /** The window's scene is in some Project's Explorer. */
  inProject: boolean;
  attachedToProjectId: string | null;
  openElsewhere: SceneLock | null;
}

export interface MaxStatus {
  projectId: string;
  connection: MaxConnection;
  attachedScene: AttachedScene | null;
  selection: { count: number; names: string[] };
  busyText: string | null;
  /** Every Max window on this workstation. Empty while 3ds Max is not running. */
  instances: MaxInstance[];
  maxRunning: boolean;
  /** The session stopped because 3ds Max stopped responding or closed. */
  interrupted: boolean;
  sceneLock: SceneLock | null;
}

export interface OpenScene {
  fileName: string;
  path: string;
}

export interface ExplorerItem {
  id: string;
  projectId: string;
  section: 'scenes' | 'references' | 'outputs';
  name: string;
  path: string;
  type: 'max' | 'image' | 'exr' | 'pdf' | 'video' | 'dwg';
  sizeBytes: number;
  modifiedAt: string;
  media: MediaRef | null;
  isAttached?: boolean;
  outputLabel?: OutputLabel;
  missingFiles?: number;
  note?: string;
}

export interface TaskItem {
  id: string;
  projectId: string;
  title: string;
  role: RoleId | null;
  state: 'running' | 'waiting' | 'done' | 'failed';
  progress: number | null;
  startedAt: string;
  finishedAt?: string;
  detail?: string;
  error?: string;
  /** What the Task follows. Set for every Task that follows a Change. */
  link: TaskLink | null;
}

export interface TaskLink {
  kind: 'change' | 'render-job' | 'scene-check' | 'workflow-run';
  id: string;
}

export interface ObjectGroup {
  name: string;
  objectIds: string[];
}

export interface ChangeItem {
  objectId: string;
  objectName: string;
  property: string;
  before: string;
  after: string;
  locked: boolean;
}

export interface Change {
  id: string;
  projectId: string;
  sceneFileName: string;
  kind: ChangeKind;
  requestKind: RequestKind;
  /** The Typed Action or Extension Command that asked for it. An addition to C7, so a Standing Approval can name it. */
  action: string;
  title: string;
  requestedBy: Person;
  role: RoleId;
  group: ObjectGroup;
  items: ChangeItem[];
  beforeMedia: MediaRef | null;
  afterMedia: MediaRef | null;
  state: ChangeState;
  applyProgress: { step: number; of: number; label: string } | null;
  approvalVia: 'person' | 'standing-approval' | null;
  decidedBy: Person | null;
  createdAt: string;
  decidedAt: string | null;
  verdictAt: string | null;
  recordId: string | null;
  reversible: boolean;
  notReversibleReason: string | null;
  costCents: number;
  standingApproval: { eligible: boolean; reason: string | null };
  /** The script of a Free Script, as the person reads it before approving. */
  script: FreeScriptText | null;
  /** A Free Script: a Recovery Point first, the Locked Set compared before and after, never a Standing Approval. */
  strictest: boolean;
  /** The Recovery Point taken before it, for a Change that cannot be reversed from a Change Record. */
  recoveryPointId: string | null;
  afterCheck: AfterCheck | null;
  reversedVia: 'change-record' | 'recovery-point' | 'after-check' | null;
}

export interface FreeScriptText {
  language: 'maxscript' | 'python';
  code: string;
  /** Counted by the Guard. */
  lineCount: number;
  statedPurpose: string;
}

/** What the Guard found when it compared the scene before and after a Free Script or an Extension Command. */
export interface AfterCheck {
  ranAt: string;
  objectsBefore: number;
  objectsAfter: number;
  materialAssignmentsChanged: number;
  lockedSet: 'unchanged' | 'differs';
  differing: { objectId: string; objectName: string; what: string }[];
  declared: 'matches' | 'changed-more-than-declared' | 'not-declared';
  outsideDeclared: string[];
  action: 'none' | 'undone' | 'recovery-point-offered';
}

export interface ChangeRecord {
  id: string;
  changeId: string;
  projectId: string;
  sceneFileName: string;
  writtenAt: string;
  items: { objectId: string; objectName: string; property: string; before: string; after: string }[];
  filesCreated: string[];
  reversal: 'from-record' | 'recovery-point';
}

export interface StandingApproval {
  id: string;
  projectId: string;
  sessionId: string;
  kind: ChangeKind;
  requestKind: RequestKind;
  action: string;
  /** The property the approved Change wrote, so a "Bump amount" approval covers no other property. */
  property: string | null;
  group: ObjectGroup;
  grantedBy: Person;
  grantedAt: string;
}

export interface Session {
  id: string;
  projectId: string;
  startedAt: string;
  recoveryPoint: { fileName: string; takenAt: string } | null;
  standingApprovals: StandingApproval[];
  state: 'active' | 'interrupted';
  recoveryPointId: string | null;
}

export type RecoveryPointReason =
  | 'session-start'
  | 'before-free-script'
  | 'before-extension-command'
  | 'before-restore'
  | 'by-person';

/** A saved state of the whole scene. Kept in `<scene folder>/_sthyra_recovery/`, at most five per Project. */
export interface RecoveryPoint {
  id: string;
  projectId: string;
  sceneFileName: string;
  fileName: string;
  folder: string;
  takenAt: string;
  /** The person's name. */
  takenBy: string;
  sizeBytes: number;
  changeId: string | null;
  reason: RecoveryPointReason;
  method: 'file-copy' | 'saved-from-max';
}

/** What restoring a Recovery Point would discard, computed when asked. */
export interface RestorePreview {
  point: RecoveryPoint;
  changes: { id: string; title: string; state: ChangeState }[];
  standingApprovals: number;
  ownWorkNote: string;
}

export interface RestoreOutcome {
  point: RecoveryPoint;
  /** The Recovery Point taken just before the restore. */
  beforeRestore: RecoveryPoint;
  /** The Changes that are no longer in the scene, newest first. */
  reversedChangeIds: string[];
}

export interface Quote {
  id: string;
  projectId: string;
  label: string;
  connectorId: string;
  connectorName: string;
  role: RoleId;
  amountCents: number;
  spendAfterCents: number;
  capCents: number;
  warning: boolean;
  state: 'awaiting' | 'declined' | 'ran';
  createdAt: string;
  decidedAt: string | null;
  /** Who accepted or declined it. An addition to C7, so the Quote card can say "Accepted by …". */
  decidedBy?: Person | null;
}

export interface PlanStep {
  n: number;
  text: string;
  role: RoleId;
  level: Level;
  requestKind: RequestKind;
  paid: boolean;
  status: 'done' | 'running' | 'waiting' | 'pending' | 'stopped' | 'reversed';
  quoteId?: string;
  changeId?: string;
}

export interface Plan {
  id: string;
  projectId: string;
  sceneFileName: string;
  summary: string;
  steps: PlanStep[];
}

export interface Refusal {
  code: RefusalCode;
  reason: string;
  objectNames: string[];
}

export type ChatAuthor = { kind: 'person'; person: Person } | { kind: 'role'; role: RoleId } | { kind: 'guard' };

export type ChatBlock =
  | { type: 'text'; text: string }
  | { type: 'attachment'; fileName: string; media: MediaRef | null; withheldFromAi: boolean }
  | { type: 'plan'; planId: string }
  | { type: 'quote'; quoteId: string }
  | { type: 'change'; changeId: string }
  | { type: 'look-result'; title: string; rows: { label: string; value: string }[] }
  | { type: 'refusal'; refusal: Refusal }
  | { type: 'outcome'; changeId: string; verdict: 'kept' | 'reversed' | 'rejected'; text: string }
  | { type: 'picture'; pictureId: string; media: MediaRef | null; label: OutputLabel; caption: string }
  | { type: 'notice'; tone: 'info' | 'warning'; text: string }
  | { type: 'proposal'; proposalId: string }
  | { type: 'workflow-run'; runId: string }
  | {
      type: 'review';
      title: string;
      role: RoleId;
      verdict: 'passes' | 'worth-a-look';
      rows: { label: string; value: string }[];
    };

export interface ChatMessage {
  id: string;
  projectId: string;
  at: string;
  author: ChatAuthor;
  blocks: ChatBlock[];
}

export interface Conversation {
  projectId: string;
  messages: ChatMessage[];
  plans: Record<string, Plan>;
  quotes: Record<string, Quote>;
  changes: Record<string, Change>;
  proposals: Record<string, Proposal>;
}

export interface SuggestedRequest {
  id: string;
  projectId: string;
  label: string;
}

/** "Suggested" holds the three suggested requests; every other group holds the scripted sample requests. */
export interface SampleRequestGroup {
  group: string;
  requests: SuggestedRequest[];
}

export interface AttachmentInput {
  fileName: string;
  media: MediaRef | null;
}

export interface HistoryEntry {
  id: string;
  seq: number;
  projectId: string;
  at: string;
  kind: HistoryKind;
  summary: string;
  person: string | null;
  role: RoleId | null;
  level: Level | null;
  changeId: string | null;
  costCents: number;
}

export interface HistoryQuery {
  text?: string;
  kinds?: HistoryKind[];
  role?: RoleId;
  person?: string;
}

export interface StandingRule {
  id: string;
  projectId: string;
  text: string;
  state: 'confirmed' | 'proposed';
  proposedBy: RoleId | null;
  basis: string | null;
  confirmedBy: string | null;
  at: string;
}

export interface LockedSetProposal {
  id: string;
  projectId: string;
  count: number;
  objectIds: string[];
  objectNames: string[];
  reason: string;
  proposedBy: RoleId;
  proposedAt: string;
}

export interface LockedObject {
  objectId: string;
  name: string;
  layer: string;
}

export interface LockedSet {
  projectId: string;
  count: number;
  examples: LockedObject[];
  unlockedRecently: LockedObject[];
  lastCheckedAt: string;
  lastCheckResult: 'unchanged' | 'differs';
  namedBy: string;
  proposals: LockedSetProposal[];
}

export interface ClientNote {
  id: string;
  text: string;
  from: string;
  receivedAt: string;
  state: 'open' | 'done';
  conflict: { with: 'standing-rule' | 'locked-set'; text: string } | null;
}

export interface Shot {
  id: string;
  projectId: string;
  camera: string;
  status: 'draft' | 'sent' | 'approved';
  latestRender: MediaRef | null;
  renderedFromScene: string;
  renderedAt: string;
  resolution: string;
  notes: ClientNote[];
  aiSpendCents: number;
  renderHours: number;
  revisionRounds: number;
}

export interface Picture {
  id: string;
  projectId: string;
  label: OutputLabel;
  title: string;
  camera: string | null;
  media: MediaRef | null;
  madeNote: {
    sourceRender: string | null;
    service: string;
    model: string | null;
    instruction: string | null;
    costCents: number;
    date: string;
  };
  watermarked: boolean;
  preservationFlag: string | null;
  canSendToClient: boolean;
  cannotSendReason: string | null;
  sentToClientAt: string | null;
}

export interface RenderJob {
  id: string;
  projectId: string;
  camera: string;
  sceneFileName: string;
  resolution: string;
  state: 'queued' | 'rendering' | 'done' | 'failed' | 'cancelled';
  progress: number;
  workstationId: string | null;
  submittedBy: string;
  submittedAt: string;
  etaMinutes: number | null;
  memoryNeedGb: number;
  attempts: number;
  failure: string | null;
  output: MediaRef | null;
}

export interface PoolWorkstation {
  id: string;
  name: string;
  artist: string;
  state: 'free' | 'rendering' | 'taken-back' | 'offline';
  memoryGb: number;
  memoryUsedGb: number | null;
  gpu: string;
  currentJobId: string | null;
  note: string | null;
}

export interface LicenceNote {
  source: string;
  licence: string;
  account: string | null;
  date: string;
}

export interface LibraryItem {
  id: string;
  kind: 'material' | 'asset';
  name: string;
  category: string;
  tags: string[];
  media: MediaRef | null;
  swatch: string | null;
  /** null displays as "source unknown". */
  licenceNote: LicenceNote | null;
  sourceId: string | null;
  addedAt: string;
  usedIn: string[];
  generated: boolean;
  detail: string;
  /** What is incomplete about it (a missing map, a small largest map); absent or empty when nothing is. */
  incomplete?: string[];
}

export interface LibraryQuery {
  text?: string;
  kind?: 'material' | 'asset';
  sourceClass?: SourceClass;
  sourceUnknownOnly?: boolean;
}

export interface LibraryMatch {
  item: LibraryItem;
  /** 0 to 1. */
  similarity: number;
}

export interface SamplePicture {
  id: string;
  label: string;
  media: MediaRef;
}

export interface Source {
  id: string;
  name: string;
  sourceClass: SourceClass;
  state: 'ready' | 'signed-in' | 'signed-out' | 'waiting-written-answer';
  stateText: string;
  itemCount: number;
}

export interface HoldingCheck {
  name: string;
  state: 'passed' | 'failed' | 'running' | 'waiting' | 'not-needed';
  detail: string | null;
}

export interface HoldingItem {
  id: string;
  fileName: string;
  sourceId: string;
  sourceName: string;
  arrivedAt: string;
  sizeBytes: number;
  kind: 'material' | 'asset';
  checks: HoldingCheck[];
  state: 'checking' | 'passed' | 'failed';
  licenceNote: LicenceNote | null;
  origin: 'by-itself' | 'one-at-a-time' | 'by-hand' | 'pasted-link';
}

export interface MaxPlugin {
  id: string;
  name: string;
  vendor: string;
  version: string | null;
  detected: boolean;
  neededBy: string[];
  satisfied: boolean;
  note: string | null;
}

export interface ExtensionCommand {
  id: string;
  name: string;
  level: Level;
  description: string;
  paid: boolean;
  /** What a Change-level command alters. The Guard classifies the command by this, never by its name. */
  changeKind?: ChangeKind;
  /** The Connector the command uses, whatever a request names. */
  connectorId?: string;
  /** What a paid command is quoted at when the request names no amount. */
  priceCents?: number;
}

export interface ExtensionRun {
  id: string;
  at: string;
  commandName: string;
  projectName: string;
  outcome: 'succeeded' | 'failed';
  durationSec: number;
  message: string | null;
}

export interface Extension {
  id: string;
  name: string;
  version: string;
  summary: string;
  enabled: boolean;
  needs: string[];
  outsideServices: string[];
  dataLeaving: string;
  commands: ExtensionCommand[];
  recentRuns: ExtensionRun[];
}

export interface Connector {
  id: string;
  name: string;
  sourceClass: SourceClass | null;
  state: 'ready' | 'signed-in' | 'signed-out' | 'waiting-written-answer' | 'not-connected';
  stateText: string;
  dataSentOut: string;
  sendsPictures: boolean;
  availableOnNda: boolean;
  canSignIn: boolean;
  spendCents: number;
}

/** There is no value field of any kind: keys never leave the Guard. */
export interface KeyEntry {
  id: string;
  name: string;
  storage: 'windows-credential-store';
  present: boolean;
  lastUsedAt: string | null;
  /** What uses the key, in plain words. */
  usedBy: string[];
}

export interface RoleSetting {
  role: RoleId;
  ceiling: string;
  arrivesAtStage: number;
  model: ModelId;
  does: string;
  instructions: string;
  /** What the Role may ask the Guard for, at or below its ceiling. */
  calls: { action: string; label: string; level: Level }[];
  /** What the Role is limited to, if anything beyond its ceiling. */
  scope: string | null;
}

export interface Settings {
  keys: KeyEntry[];
  defaultSetting: ProjectSetting;
  defaultCapCents: number;
  warnAtPercent: 80;
  roles: RoleSetting[];
  theme: Theme;
  seats: Seat[];
  projectCaps: { projectId: string; name: string; capCents: number; spendCents: number }[];
}

export interface ActionRequest {
  projectId: string;
  role: RoleId;
  requestKind: RequestKind;
  action: string;
  declaredLevel?: Level;
  objectIds?: string[];
  groupName?: string;
  values?: Record<string, string>;
  paid?: { connectorId: string; amountCents: number; label: string };
  sendsPicture?: { connectorId: string };
  requestedBy?: Person;
}

export type RequestOutcome =
  | { status: 'done'; level: 'look' | 'add'; rows: { label: string; value: string }[] }
  | { status: 'awaiting-decision'; changeId: string }
  | { status: 'applied-under-standing-approval'; changeId: string }
  | { status: 'quoted'; quoteId: string; warning: boolean }
  | { status: 'refused'; refusal: Refusal };

export interface DecisionStatus {
  changeId: string;
  state: ChangeState;
}

export interface GuardEvent {
  topic: Topic;
  projectId?: string;
}

export type GuardErrorCode =
  | 'not-found'
  | 'invalid-state'
  | 'invalid-input'
  | 'standing-approval-unavailable'
  | 'locked-set'
  | 'objects-differ'
  | 'cap-exceeded'
  | 'nda'
  | 'concept-not-deliverable'
  | 'holding-checks-not-passed'
  | 'sign-in-unavailable'
  | 'connector-unavailable'
  | 'extension-off'
  | 'max-unavailable'
  | 'scene-not-in-project'
  | 'scene-open-elsewhere'
  | 'confirmation-needed'
  | 'project-archived'
  | 'licence-note-incomplete'
  | 'no-official-route'
  | 'unknown-source'
  | 'artist-must-be-present'
  | 'one-at-a-time'
  | 'generated-asset-not-promoted'
  | 'pre-render-check-needed'
  | 'no-machine-with-enough-memory'
  | 'app-not-found'
  | 'unknown-sources-in-pack';

export class GuardError extends Error {
  readonly code: GuardErrorCode;
  readonly details?: { objectNames?: string[]; [key: string]: unknown };

  constructor(code: GuardErrorCode, message: string, details?: { objectNames?: string[]; [key: string]: unknown }) {
    super(message);
    this.name = 'GuardError';
    this.code = code;
    this.details = details;
  }
}

// ---------- the scene table, the Locked Set editor, the session briefing, studio standards ----------

export interface SceneObjectRow {
  objectId: string;
  name: string;
  layer: string;
  kind: 'geometry' | 'light' | 'camera' | 'helper';
  locked: boolean;
  setAside: boolean;
  material: string | null;
  origin: 'modelled' | 'cad-import' | 'merged-asset';
}

/** A Look at the scene table: filters combine; pages only. */
export interface ObjectQuery {
  text?: string;
  layer?: string;
  locked?: boolean;
  selectedOnly?: boolean;
  /** Default 0. */
  offset?: number;
  /** Default 50, at most 200. */
  limit?: number;
}

export interface ObjectPage {
  rows: SceneObjectRow[];
  total: number;
  offset: number;
  limit: number;
  /** Always the whole scene, whatever the filters. */
  layers: { name: string; total: number; locked: number }[];
  /** Set when the sample lists only part of the scene. */
  partialNote: string | null;
}

export interface LockedSetCheck {
  checkedAt: string;
  result: 'unchanged' | 'differs';
  objectsChecked: number;
  seconds: number;
  differing: { objectId: string; objectName: string; what: string }[];
}

/** What a new AI session is told before it starts. */
export interface SessionBriefing {
  projectId: string;
  identity: string;
  setting: ProjectSetting;
  /** The confirmed Standing Rules only. */
  rules: string[];
  sceneSummary: string | null;
  kept: { changeId: string; text: string }[];
  reversed: { changeId: string; text: string }[];
}

export type StandardGroup = 'naming' | 'layers' | 'units' | 'gamma' | 'locations';

export interface Standard {
  id: string;
  text: string;
  group: StandardGroup;
  enabled: boolean;
}

// ---------- leaf areas (plan N5). Declared here so screens and areas never touch this file. ----------

// proposals
export type ProposalKind = 'lighting-match' | 'camera' | 'planting' | 'component';

export interface ProposalOption {
  id: string;
  name: string;
  summary: string;
  media: MediaRef | null;
  level: Level;
  rows: { label: string; value: string }[];
  costCents: number;
}

export interface Proposal {
  id: string;
  projectId: string;
  kind: ProposalKind;
  title: string;
  role: RoleId;
  extensionName: string | null;
  camera: string | null;
  reference: MediaRef | null;
  /** One plain sentence on what waits before this can be offered in full. */
  gate: string | null;
  options: ProposalOption[];
  state: 'open' | 'chosen' | 'dismissed';
  chosenOptionId: string | null;
  outcome: RequestOutcome | null;
  createdAt: string;
}

// sceneHealth
export type SceneCheckKind = 'health' | 'pre-render' | 'standards';
export type FindingGroup =
  | 'missing-files'
  | 'broken-paths'
  | 'heavy-objects'
  | 'materials'
  | 'render-output'
  | 'render-elements'
  | 'lights'
  | 'units'
  | 'naming'
  | 'layers'
  | 'memory';
export type FindingSeverity = 'problem' | 'warning' | 'note';
export type FindingState = 'open' | 'fix-waiting' | 'fixed' | 'ignored';

export interface Finding {
  id: string;
  checkId: string;
  group: FindingGroup;
  severity: FindingSeverity;
  title: string;
  detail: string;
  objectNames: string[];
  fix: { label: string; level: Level; extensionName: string | null } | null;
  state: FindingState;
  changeId: string | null;
  ignoredNote: string | null;
}

export interface SceneCheck {
  id: string;
  projectId: string;
  sceneFileName: string;
  kind: SceneCheckKind;
  ranAt: string;
  findings: Finding[];
  memoryEstimateGb: number | null;
  passes: boolean;
}

export interface SceneDependency {
  id: string;
  projectId: string;
  fileName: string;
  path: string;
  type: 'texture' | 'proxy' | 'linked-scene' | 'hdri' | 'ies' | 'other';
  state: 'found' | 'missing' | 'drive-offline';
  usedBy: number;
  sizeBytes: number | null;
  suggestedPath: string | null;
}

export interface RelinkItem {
  id: string;
  newPath: string;
}

export type DrawingDifferenceState = 'open' | 'noted' | 'handled';

export interface DrawingDifference {
  id: string;
  objectName: string;
  locked: boolean;
  what: string;
  amountText: string;
  state: DrawingDifferenceState;
}

export interface DrawingRevision {
  id: string;
  projectId: string;
  fileName: string;
  from: string;
  receivedAt: string;
  state: 'compared' | 'waits-for-probe';
  differences: DrawingDifference[];
}

// sceneVersions
export interface SceneVersion {
  id: string;
  projectId: string;
  fileName: string;
  version: number;
  savedAt: string;
  savedBy: string;
  sizeBytes: number;
  note: string;
  isAttached: boolean;
}

export type SceneComparisonKind = 'added' | 'removed' | 'moved' | 'reshaped' | 'material' | 'light' | 'set-aside';

export interface SceneComparisonRow {
  kind: SceneComparisonKind;
  objectName: string;
  detail: string;
  locked: boolean;
  changeId: string | null;
}

export interface SceneComparison {
  /** Version ids. */
  from: string;
  to: string;
  computedAt: string;
  rows: SceneComparisonRow[];
}

export interface SetAsideObject {
  objectId: string;
  name: string;
  originalLayer: string;
  setAsideAt: string;
  by: string;
  changeId: string;
}

// shots
export type IntakeWorkKind = 'material' | 'lighting' | 'camera' | 'asset' | 'landscape' | 'modelling' | 'render' | 'other';

export interface IntakeItem {
  id: string;
  text: string;
  camera: string | null;
  workKind: IntakeWorkKind;
  conflict: ClientNote['conflict'];
  proposedStep: string | null;
  state: 'proposed' | 'accepted' | 'skipped';
}

export interface NotesIntake {
  id: string;
  projectId: string;
  from: string;
  receivedAt: string;
  readInFull: boolean;
  items: IntakeItem[];
}

export type ReviewTopic = 'exposure' | 'colour-temperature' | 'material' | 'standing-rule' | 'composition';
export type ReviewNoteState = 'open' | 'agreed' | 'dismissed';

export interface ShotReviewNote {
  id: string;
  topic: ReviewTopic;
  text: string;
  weight: 'note' | 'worth-a-look';
  state: ReviewNoteState;
}

export interface ShotReview {
  id: string;
  shotId: string;
  reviewedAt: string;
  against: { references: string[]; rules: number };
  notes: ShotReviewNote[];
}

export interface SetConsistency {
  measuredAt: string;
  median: { exposureEv: number; whiteBalanceK: number; contrast: number };
  cameras: { camera: string; exposureEv: number; whiteBalanceK: number; contrast: number; outliers: string[] }[];
}

export interface ShotRender {
  version: number;
  fileName: string;
  sceneFileName: string;
  renderedAt: string;
  media: MediaRef | null;
}

// render
export interface RenderInput {
  cameras: string[];
  resolution: string;
  when: 'now' | 'tonight';
}

export interface RenderPlan {
  cameras: string[];
  memoryNeedGb: number;
  eligible: { workstationId: string; name: string; memoryGb: number }[];
  notEligible: { workstationId: string; name: string; reason: string }[];
  preRender: { ranAt: string | null; passes: boolean; openProblems: number };
  frozenCopy: string;
  outputFolders: string[];
  licences: { needed: number; note: string };
  estimate: { hours: number; perImageCents: number };
}

export interface RenderJobDetail extends RenderJob {
  folder: string;
  frozenCopy: string;
  attemptLines: { n: number; workstation: string; outcome: RenderJob['state']; reason: string | null }[];
  messages: string[];
}

export interface CameraOutputs {
  camera: string;
  versions: { version: number; fileName: string; renderedAt: string; jobId: string | null; media: MediaRef | null }[];
}

export interface VantageState {
  installed: boolean;
  version: string | null;
  liveLink: 'not-started' | 'started';
  note: string;
}

// pictures
export interface PictureSource {
  id: string;
  kind: 'render' | 'viewport-grab';
  title: string;
  camera: string | null;
  fileName: string;
  media: MediaRef | null;
}

export interface MakePictureInput {
  sourceId: string;
  label: 'finish' | 'concept';
  instruction: string;
  connectorId: string;
}

export type MakePictureOutcome =
  | { status: 'quoted'; quoteId: string; warning: boolean }
  | { status: 'refused'; refusal: Refusal };

// film
export type FilmAppId = 'render-to-film' | 'maxfarm' | 'plate' | 'staffage';

/** One of the four separate apps. */
export interface FilmApp {
  id: FilmAppId;
  name: string;
  does: string;
  state: 'found' | 'not-found';
  version: string | null;
  note: string | null;
  lastOpenedAt: string | null;
}

export interface Clip {
  id: string;
  projectId: string;
  title: string;
  camera: string | null;
  label: 'finish' | 'concept';
  poster: MediaRef | null;
  seconds: number;
  madeNote: Picture['madeNote'];
  watermarked: boolean;
  canSendToClient: boolean;
  cannotSendReason: string | null;
  sentToClientAt: string | null;
  filedFrom: string | null;
}

export interface StoryboardShot {
  id: string;
  n: number;
  camera: string;
  move: string;
  seconds: number;
  note: string;
  media: MediaRef | null;
}

export interface Storyboard {
  projectId: string;
  title: string;
  updatedAt: string;
  writtenBy: string;
  shots: StoryboardShot[];
}

export interface PathCheck {
  camera: string;
  frames: number;
  findings: {
    kind: 'clipping' | 'speed-spike' | 'frame-range' | 'flicker-risk';
    atFrame: number | null;
    text: string;
    weight: 'problem' | 'warning';
  }[];
}

// librarySources
export interface SourceDetail extends Source {
  route: string;
  licence: string;
  account: string | null;
  termsReadAt: string | null;
  whyThisClass: string;
  hosts: string[];
  fetches: 'by-itself' | 'one-at-a-time' | 'by-a-person';
}

export interface SourceResult {
  id: string;
  sourceId: string;
  name: string;
  kind: 'material' | 'asset';
  media: MediaRef | null;
  licence: string;
  detail: string;
  sizeBytes: number;
  inLibrary: boolean;
}

export interface LinkCheck {
  address: string;
  sourceId: string | null;
  sourceName: string | null;
  sourceClass: SourceClass | null;
  allowed: boolean;
  reason: string;
}

export interface ByHandInput {
  fileName: string;
  sourceId: string | null;
  otherSourceName: string | null;
  licence: string;
  account: string | null;
  kind: 'material' | 'asset';
}

export interface ByHandFile {
  fileName: string;
  sizeBytes: number;
  kind: 'material' | 'asset' | 'other';
}

export interface HoldingItemDetail extends HoldingItem {
  facts: { label: string; value: string; flag: 'ok' | 'warning' | null }[];
  checkDetail: { name: string; state: HoldingCheck['state']; detail: string | null; needsMax: boolean }[];
}

export interface LibraryFolder {
  id: string;
  path: string;
  label: string;
  storage: 'workstation' | 'nas' | 'external-drive';
  state: 'indexed' | 'indexing' | 'drive-offline';
  itemCount: number;
  indexedAt: string | null;
  /** 0 to 1 while indexing. */
  progress: number | null;
}

// libraryItems
export interface LibraryItemDetail extends LibraryItem {
  /** Materials. */
  maps: { name: string; resolution: string; present: boolean }[];
  /** Assets. */
  facts: { label: string; value: string; flag: 'ok' | 'warning' | null }[];
  incomplete: string[];
  folderPath: string;
  promotedBy: string | null;
  promotedAt: string | null;
}

// hubDetails
export interface ExtensionSetting {
  id: string;
  label: string;
  kind: 'switch' | 'choice' | 'text';
  value: string | boolean;
  options?: string[];
  description: string;
}

export interface ExtensionDetail extends Extension {
  documentation: { heading: string; body: string }[];
  settings: ExtensionSetting[];
  needsDetail: { name: string; wants: string; found: string | null; met: boolean }[];
  roles: RoleId[];
  keyKeptIn: string;
  waitingChanges: { id: string; title: string }[];
  /** Keyed by ExtensionRun id. */
  runDetail: Record<
    string,
    { error: string | null; afterCheck: 'matches' | 'changed-more-than-declared' | null; changeId: string | null; undone: boolean }
  >;
  /** Keyed by ExtensionCommand id. */
  commandDetail: Record<string, { inputs: { name: string; kind: string; required: boolean }[]; returns: string; longRunning: boolean }>;
}

export interface ConnectorDetail extends Connector {
  keyId: string | null;
  keyPresent: boolean;
  spendLines: { label: string; cents: number }[];
  lastUsedAt: string | null;
  writtenAnswer: { asked: string; state: 'drafted' | 'sent'; since: string | null } | null;
}

export interface SdkDocument {
  sections: { heading: string; body: string }[];
}

// workflows
export interface WorkflowStep {
  n: number;
  text: string;
  requestKind: 'typed-action' | 'extension-command';
  action: string;
  role: RoleId;
  level: Level;
  paid: boolean;
  approvalPoint: boolean;
}

export type WorkflowRunState = 'running' | 'waiting-approval' | 'waiting-quote' | 'done' | 'stopped' | 'failed';

export interface WorkflowRun {
  id: string;
  workflowId: string;
  workflowName: string;
  projectId: string;
  projectName: string;
  startedAt: string;
  state: WorkflowRunState;
  atStep: number;
  steps: { n: number; status: PlanStep['status']; changeId?: string; quoteId?: string; note?: string }[];
}

export interface Workflow {
  id: string;
  name: string;
  summary: string;
  writtenFrom: string;
  createdBy: string;
  createdAt: string;
  steps: WorkflowStep[];
  runs: WorkflowRun[];
}

/** A step as a draft holds it: any request kind, so the Guard can refuse a Free Script step when it is saved. */
export type WorkflowDraftStep = Omit<WorkflowStep, 'requestKind'> & { requestKind: RequestKind };

/** An unsaved Workflow. */
export interface WorkflowDraft {
  name: string;
  summary: string;
  writtenFrom: string;
  steps: WorkflowDraftStep[];
}

// setup
export type SetupStepId = 'seat' | 'guard' | 'max' | 'key' | 'folders' | 'defaults';

export interface SetupStatus {
  complete: boolean;
  steps: { id: SetupStepId; state: 'done' | 'to-do' | 'skipped'; detail: string }[];
  seat: Seat | null;
}

export interface AboutSeat {
  appVersion: string;
  guardVersion: string;
  bridge: string;
  dataFolder: string;
  indexedItems: number;
}

// projects
export interface ProjectUpdateInput {
  name?: string;
  setting?: ProjectSetting;
  capCents?: number;
  confirmSettingChange?: boolean;
}

export interface ProjectFolder {
  path: string;
  label: string;
  storage: LibraryFolder['storage'];
  state: 'online' | 'drive-offline';
}

export interface DeskView {
  linked: boolean;
  deskProjectName: string | null;
  readAt: string;
  deadlines: { id: string; title: string; dueAt: string; state: 'ahead' | 'due-soon' | 'late' | 'done' }[];
  tasks: { id: string; title: string; assignee: string; state: 'to-do' | 'doing' | 'done'; dueAt: string | null }[];
}

// delivery
export interface DeliveryPack {
  projectId: string;
  finals: { pictureId: string; title: string; camera: string | null; label: OutputLabel; included: boolean; excludedReason: string | null }[];
  licenceReport: {
    itemId: string;
    name: string;
    kind: 'material' | 'asset';
    source: string;
    licence: string;
    account: string | null;
    date: string;
    flag: 'ok' | 'source-unknown' | 'generated-asset';
  }[];
  sceneFiles: { fileName: string; sizeBytes: number; state: 'gathered' | 'missing' | 'drive-offline' }[];
  historyEntries: number;
  builtAt: string | null;
  folder: string | null;
}

export interface ReviewHandoff {
  id: string;
  sentAt: string;
  sentBy: string;
  pictureTitles: string[];
  state: 'sent' | 'comments-in' | 'closed';
  comments: number;
}
