// In-memory state of the sample Guard, and its event stream.
// History is append-only: the store offers a way to add an entry and no way to edit or remove one.

import type {
  ChangeRecord,
  Change,
  ChatMessage,
  Connector,
  ExplorerItem,
  Extension,
  FolderScan,
  GuardEvent,
  HistoryEntry,
  HistoryKind,
  HoldingItem,
  KeyEntry,
  LibraryItem,
  LockedSetProposal,
  MaxInstance,
  MaxPlugin,
  MaxStatus,
  Picture,
  Plan,
  PoolWorkstation,
  Project,
  ProjectSetting,
  Proposal,
  Quote,
  RecoveryPoint,
  RenderJob,
  RoleSetting,
  SampleFolder,
  SamplePicture,
  Seat,
  Session,
  Shot,
  Standard,
  StandingRule,
  TaskItem,
  Theme,
  Topic,
  Level,
  RoleId,
} from '../types';

/** One object in a sample scene table. Values are plain strings keyed by property name. */
export interface SceneObject {
  id: string;
  projectId: string;
  name: string;
  layer: string;
  locked: boolean;
  props: Record<string, string>;
  kind: 'geometry' | 'light' | 'camera' | 'helper';
  origin: 'modelled' | 'cad-import' | 'merged-asset';
  /** The locked state the Guard compares against: set when the object is locked, null when it is not. */
  fingerprint: string | null;
}

/** A Max window as the sample Guard keeps it: the public fields plus what attaching needs. */
export interface MaxWindow extends MaxInstance {
  objectCount: number;
  renderer: string;
}

export interface LockedSetMeta {
  lastCheckedAt: string;
  lastCheckResult: 'unchanged' | 'differs';
  namedBy: string;
  /** Locked objects that are only a number: the count minus the known locked objects. */
  unknownLocked: number;
  unlockedRecently: string[];
  proposals: LockedSetProposal[];
}

export interface State {
  seats: Seat[];
  projects: Project[];
  spendLines: Record<string, { label: string; cents: number }[]>;
  /** Per Project: selection, busy text, interruption and scene lock. Connection and instances are derived on read. */
  maxStatus: Record<string, MaxStatus>;
  /** The Max windows on this workstation, kept while 3ds Max is closed so they come back when it opens. */
  maxWindows: MaxWindow[];
  maxRunning: boolean;
  scene: SceneObject[];
  explorer: ExplorerItem[];
  tasks: TaskItem[];
  /** Which task follows which Change. */
  taskChange: Record<string, string>;
  messages: ChatMessage[];
  plans: Plan[];
  quotes: Quote[];
  changes: Change[];
  records: ChangeRecord[];
  sessions: Session[];
  rules: StandingRule[];
  lockedSets: Record<string, LockedSetMeta>;
  shots: Shot[];
  pictures: Picture[];
  renderJobs: RenderJob[];
  pool: PoolWorkstation[];
  library: LibraryItem[];
  holding: HoldingItem[];
  samplePictures: SamplePicture[];
  pictureMatches: Record<string, { itemId: string; similarity: number }[]>;
  maxPlugins: MaxPlugin[];
  extensions: Extension[];
  connectors: Connector[];
  keys: KeyEntry[];
  roles: RoleSetting[];
  defaultSetting: ProjectSetting;
  defaultCapCents: number;
  /** How many times the person has set the default setting or cap: set-up reads it to know the defaults were confirmed. */
  defaultsConfirmations: number;
  theme: Theme;
  sampleFolders: SampleFolder[];
  folderScans: Record<string, FolderScan>;
  /** Oldest first; at most five per Project. */
  recoveryPoints: RecoveryPoint[];
  standards: Standard[];
  proposals: Proposal[];
  /** What each Free Script wrote, so restoring the Recovery Point before it can put the scene back. */
  scriptEffects: Record<string, { objectId: string; property: string; before: string; after: string }[]>;
  /**
   * The order in which Recovery Points were taken and Changes applied, keyed by id. The sample clock can stand
   * still, so times alone cannot say which came first. Seeded ones are 0 and fall back to their times.
   */
  sequence: Record<string, number>;
  /** Each leaf area keeps its own data here, under its area name. */
  areas: Record<string, unknown>;
  counters: { change: number; quote: number; message: number; history: number; other: number; sequence: number };
}

export interface NewHistoryEntry {
  projectId: string;
  kind: HistoryKind;
  summary: string;
  person?: string | null;
  role?: RoleId | null;
  level?: Level | null;
  changeId?: string | null;
  costCents?: number;
  at?: string;
}

export function clone<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);
}

export class Store {
  readonly state: State;
  private readonly history: HistoryEntry[];
  private readonly listeners = new Set<(e: GuardEvent) => void>();
  private readonly clock: () => Date;

  constructor(state: State, seededHistory: HistoryEntry[], clock: () => Date) {
    this.state = state;
    this.history = seededHistory.map((e) => Object.freeze({ ...e }));
    this.clock = clock;
  }

  nowIso(): string {
    return this.clock().toISOString();
  }

  nextId(counter: keyof State['counters'], prefix: string): string {
    const n = this.state.counters[counter];
    this.state.counters[counter] = n + 1;
    return `${prefix}-${String(n).padStart(4, '0')}`;
  }

  /** The only way to write History: append one entry. */
  appendHistory(entry: NewHistoryEntry): HistoryEntry {
    const seq = this.history.filter((e) => e.projectId === entry.projectId).reduce((max, e) => Math.max(max, e.seq), 0) + 1;
    const stored: HistoryEntry = Object.freeze({
      id: this.nextId('history', 'h'),
      seq,
      projectId: entry.projectId,
      at: entry.at ?? this.nowIso(),
      kind: entry.kind,
      summary: entry.summary,
      person: entry.person ?? null,
      role: entry.role ?? null,
      level: entry.level ?? null,
      changeId: entry.changeId ?? null,
      costCents: entry.costCents ?? 0,
    });
    this.history.push(stored);
    return stored;
  }

  /** Copies of one Project's History, oldest first. */
  readHistory(projectId: string): HistoryEntry[] {
    return this.history.filter((e) => e.projectId === projectId).map((e) => ({ ...e }));
  }

  subscribe(listener: (e: GuardEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(topics: Topic[], projectId?: string): void {
    for (const topic of topics) {
      for (const listener of [...this.listeners]) listener({ topic, projectId });
    }
  }
}
