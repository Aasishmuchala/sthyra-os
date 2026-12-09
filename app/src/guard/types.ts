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
  | 'session';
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
  | 'connector-unavailable';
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
  | 'settings';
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

export interface MaxStatus {
  projectId: string;
  connection: 'connected' | 'busy' | 'dialog-waiting' | 'not-connected';
  attachedScene: AttachedScene | null;
  selection: { count: number; names: string[] };
  busyText: string | null;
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
  | { type: 'notice'; tone: 'info' | 'warning'; text: string };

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
}

export interface SuggestedRequest {
  id: string;
  projectId: string;
  label: string;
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
}

export interface RoleSetting {
  role: RoleId;
  ceiling: string;
  arrivesAtStage: number;
  model: ModelId;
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
  | 'extension-off';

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
