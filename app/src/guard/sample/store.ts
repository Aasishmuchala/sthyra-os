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
  MaxPlugin,
  MaxStatus,
  OpenScene,
  Picture,
  Plan,
  PoolWorkstation,
  Project,
  ProjectSetting,
  Quote,
  RenderJob,
  RoleSetting,
  SampleFolder,
  SamplePicture,
  Seat,
  Session,
  Shot,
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
  maxStatus: Record<string, MaxStatus>;
  openScenes: (OpenScene & { objectCount: number; maxVersion: string; renderer: string })[];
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
  theme: Theme;
  sampleFolders: SampleFolder[];
  folderScans: Record<string, FolderScan>;
  counters: { change: number; quote: number; message: number; history: number; other: number };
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
