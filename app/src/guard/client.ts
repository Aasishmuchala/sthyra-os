// The two surfaces of the Guard.
// GuardClient is the person's side: screens use it, and only it can approve.
// GuardTools is the only surface the AI reaches; it has no approval method.

import type {
  ActionRequest,
  AttachmentInput,
  BringInInput,
  Change,
  ChangeRecord,
  Connector,
  Conversation,
  DecisionStatus,
  Extension,
  ExplorerItem,
  FolderScan,
  GuardEvent,
  HistoryEntry,
  HistoryQuery,
  HoldingItem,
  LibraryItem,
  LibraryMatch,
  LibraryQuery,
  LockedSet,
  MaxPlugin,
  MaxStatus,
  ModelId,
  NewProjectInput,
  OpenScene,
  Picture,
  PoolWorkstation,
  Project,
  ProjectSetting,
  Quote,
  RenderJob,
  RequestOutcome,
  RoleId,
  SampleFolder,
  SamplePicture,
  Session,
  Settings,
  Shot,
  Source,
  SpendSummary,
  StandingRule,
  SuggestedRequest,
  TaskItem,
  Theme,
} from './types';

export interface SendInput {
  text: string;
  attachments?: AttachmentInput[];
  suggestionId?: string;
}

export interface GuardClient {
  now(): Date;
  subscribe(listener: (e: GuardEvent) => void): () => void;

  projects: {
    list(): Promise<Project[]>;
    get(id: string): Promise<Project>;
    spend(id: string): Promise<SpendSummary>;
    create(input: NewProjectInput): Promise<Project>;
    sampleFolders(): Promise<SampleFolder[]>;
    scanFolder(folder: string): Promise<FolderScan>;
    bringIn(input: BringInInput): Promise<Project>;
  };

  max: {
    status(projectId: string): Promise<MaxStatus>;
    openScenes(): Promise<OpenScene[]>;
    attach(projectId: string, fileName: string): Promise<MaxStatus>;
  };

  explorer: {
    list(projectId: string): Promise<ExplorerItem[]>;
  };

  tasks: {
    list(projectId: string): Promise<TaskItem[]>;
  };

  conversation: {
    get(projectId: string): Promise<Conversation>;
    /** Always three. */
    suggestions(projectId: string): Promise<SuggestedRequest[]>;
    send(projectId: string, input: SendInput): Promise<void>;
  };

  changes: {
    list(projectId: string): Promise<Change[]>;
    get(changeId: string): Promise<Change>;
    record(changeId: string): Promise<ChangeRecord | null>;
  };

  decisions: {
    /** Resolves when the Change reaches 'awaiting-verdict'. */
    approve(changeId: string, options?: { standingApproval?: boolean }): Promise<Change>;
    reject(changeId: string, note?: string): Promise<Change>;
    keep(changeId: string): Promise<Change>;
    reverse(changeId: string, options?: { confirmDiffering?: boolean }): Promise<Change>;
    /** Resolves when the Quote has 'ran'. */
    acceptQuote(quoteId: string): Promise<Quote>;
    declineQuote(quoteId: string): Promise<Quote>;
  };

  session: {
    get(projectId: string): Promise<Session>;
    revokeStandingApproval(id: string): Promise<Session>;
    end(projectId: string): Promise<Session>;
  };

  /** History is append-only: listing is the only method. Newest first. */
  history: {
    list(projectId: string, query?: HistoryQuery): Promise<HistoryEntry[]>;
  };

  rules: {
    list(projectId: string): Promise<StandingRule[]>;
    add(projectId: string, text: string): Promise<StandingRule>;
    confirm(id: string): Promise<StandingRule>;
    dismiss(id: string): Promise<void>;
    retire(id: string): Promise<void>;
  };

  lockedSet: {
    get(projectId: string): Promise<LockedSet>;
    acceptProposal(id: string): Promise<LockedSet>;
    dismissProposal(id: string): Promise<LockedSet>;
    unlock(projectId: string, objectIds: string[]): Promise<LockedSet>;
    lock(projectId: string, objectIds: string[]): Promise<LockedSet>;
  };

  shots: {
    list(projectId: string): Promise<Shot[]>;
    setStatus(shotId: string, status: Shot['status']): Promise<Shot>;
    resolveNote(shotId: string, noteId: string): Promise<Shot>;
  };

  pictures: {
    list(projectId: string): Promise<Picture[]>;
    sendToClient(pictureId: string): Promise<Picture>;
  };

  render: {
    jobs(projectId: string): Promise<RenderJob[]>;
    pool(): Promise<PoolWorkstation[]>;
    retry(jobId: string): Promise<RenderJob>;
    cancel(jobId: string): Promise<RenderJob>;
  };

  library: {
    search(query: LibraryQuery): Promise<LibraryItem[]>;
    samplePictures(): Promise<SamplePicture[]>;
    searchByPicture(samplePictureId: string): Promise<LibraryMatch[]>;
    sources(): Promise<Source[]>;
    holding(): Promise<HoldingItem[]>;
    fileIntoLibrary(holdingId: string): Promise<LibraryItem>;
    discard(holdingId: string): Promise<void>;
  };

  hub: {
    maxPlugins(): Promise<MaxPlugin[]>;
    extensions(): Promise<Extension[]>;
    setExtensionEnabled(id: string, enabled: boolean): Promise<Extension>;
    connectors(): Promise<Connector[]>;
    signIn(id: string): Promise<Connector>;
    signOut(id: string): Promise<Connector>;
  };

  settings: {
    get(): Promise<Settings>;
    setTheme(theme: Theme): Promise<Settings>;
    setDefaultSetting(setting: ProjectSetting): Promise<Settings>;
    setDefaultCap(cents: number): Promise<Settings>;
    setProjectCap(projectId: string, cents: number): Promise<Settings>;
    setRoleModel(role: RoleId, model: ModelId): Promise<Settings>;
  };
}

/** The only surface the AI reaches. It has no approval method. */
export interface GuardTools {
  submit(request: ActionRequest): Promise<RequestOutcome>;
  checkDecision(changeId: string): Promise<DecisionStatus>;
}

export type SampleGuard = GuardClient & { tools: GuardTools };

export interface SampleGuardOptions {
  /** Delay before every reply, in ms. Default 180. */
  latencyMs?: number;
  /** Delay between the three apply steps, in ms. Default 700. */
  applyStepMs?: number;
  now?: () => Date;
  initialTheme?: Theme;
}
