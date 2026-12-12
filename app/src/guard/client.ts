// The two surfaces of the Guard.
// GuardClient is the person's side: screens use it, and only it can approve.
// GuardTools is the only surface the AI reaches; it has no approval method.
// Each leaf area's methods are an interface of their own, so the sample Guard's area files can be typed by it.

import type {
  AboutSeat,
  ActionRequest,
  AttachmentInput,
  BringInInput,
  ByHandFile,
  ByHandInput,
  CameraOutputs,
  Change,
  ChangeRecord,
  Clip,
  Connector,
  ConnectorDetail,
  Conversation,
  DecisionStatus,
  DeliveryPack,
  DeskView,
  DrawingDifferenceState,
  DrawingRevision,
  Extension,
  ExtensionDetail,
  ExplorerItem,
  FilmApp,
  FilmAppId,
  Finding,
  FolderScan,
  GuardEvent,
  HistoryEntry,
  HistoryQuery,
  HoldingItem,
  HoldingItemDetail,
  LibraryFolder,
  LibraryItem,
  LibraryItemDetail,
  LibraryMatch,
  LibraryQuery,
  LicenceNote,
  LinkCheck,
  LockedSet,
  LockedSetCheck,
  MakePictureInput,
  MakePictureOutcome,
  MaxInstance,
  MaxInstanceState,
  MaxPlugin,
  MaxStatus,
  ModelId,
  NewProjectInput,
  NotesIntake,
  ObjectPage,
  ObjectQuery,
  OpenScene,
  PathCheck,
  Picture,
  PictureSource,
  PoolWorkstation,
  Project,
  ProjectFolder,
  ProjectSetting,
  ProjectUpdateInput,
  Proposal,
  Quote,
  RecoveryPoint,
  RelinkItem,
  RenderInput,
  RenderJob,
  RenderJobDetail,
  RenderPlan,
  RequestOutcome,
  RestoreOutcome,
  RestorePreview,
  ReviewHandoff,
  ReviewNoteState,
  RoleId,
  SampleFolder,
  SamplePicture,
  SampleRequestGroup,
  SceneCheck,
  SceneCheckKind,
  SceneComparison,
  SceneDependency,
  SceneVersion,
  SdkDocument,
  Session,
  SessionBriefing,
  SetAsideObject,
  SetConsistency,
  SetupStatus,
  Settings,
  Shot,
  ShotRender,
  ShotReview,
  Source,
  SourceDetail,
  SourceResult,
  SpendSummary,
  Standard,
  StandardGroup,
  StandingRule,
  Storyboard,
  SuggestedRequest,
  TaskItem,
  Theme,
  VantageState,
  Workflow,
  WorkflowDraft,
  WorkflowRun,
} from './types';

export interface SendInput {
  text: string;
  attachments?: AttachmentInput[];
  suggestionId?: string;
}

// ---------- leaf areas (plan N5): one interface each ----------

/** proposals (T4), member `proposals`. */
export interface ProposalsMethods {
  get(id: string): Promise<Proposal>;
  /** Runs the option through the Guard and stores the outcome on the proposal. */
  choose(id: string, optionId: string): Promise<Proposal>;
  dismiss(id: string): Promise<Proposal>;
}

/** sceneHealth (T5), on member `scene`. */
export interface SceneHealthMethods {
  checks(projectId: string): Promise<SceneCheck[]>;
  runCheck(projectId: string, kind: SceneCheckKind): Promise<SceneCheck>;
  /** The outcome of the fix's request: a Change waiting for a decision, or the refusal. */
  fix(findingId: string): Promise<RequestOutcome>;
  ignore(findingId: string, note: string): Promise<Finding>;
  dependencies(projectId: string): Promise<SceneDependency[]>;
  relink(projectId: string, items: RelinkItem[]): Promise<RequestOutcome>;
  drawings(projectId: string): Promise<DrawingRevision[]>;
  setDrawingDifferenceState(differenceId: string, state: DrawingDifferenceState): Promise<DrawingRevision>;
}

/** sceneVersions (T6), on member `scene`. */
export interface SceneVersionsMethods {
  versions(projectId: string): Promise<SceneVersion[]>;
  saveAsVersion(projectId: string, note?: string): Promise<SceneVersion>;
  compare(projectId: string, fromVersionId: string, toVersionId: string): Promise<SceneComparison>;
  setAside(projectId: string): Promise<SetAsideObject[]>;
}

/** The scene table (T1), on member `scene`. */
export interface SceneTableMethods {
  /** A Look for a person: pages only. */
  objects(projectId: string, query?: ObjectQuery): Promise<ObjectPage>;
}

/** shots (T7), on member `shots`. */
export interface ShotsAreaMethods {
  /** The six-line sample notes. */
  sampleNotes(): Promise<string>;
  readNotes(projectId: string, input: { text: string; from: string }): Promise<NotesIntake>;
  /** Every intake of the Project, newest first. */
  intake(projectId: string): Promise<NotesIntake[]>;
  assignCamera(intakeId: string, itemId: string, camera: string): Promise<NotesIntake>;
  acceptItem(intakeId: string, itemId: string): Promise<NotesIntake>;
  skipItem(intakeId: string, itemId: string): Promise<NotesIntake>;
  /** The latest review of the Shot, if any. */
  review(shotId: string): Promise<ShotReview | null>;
  requestReview(shotId: string): Promise<ShotReview>;
  setReviewNoteState(reviewId: string, noteId: string, state: ReviewNoteState): Promise<ShotReview>;
  consistency(projectId: string): Promise<SetConsistency>;
  renders(shotId: string): Promise<ShotRender[]>;
}

/** render (T9), on member `render`. */
export interface RenderAreaMethods {
  cameras(projectId: string): Promise<string[]>;
  plan(projectId: string, input: RenderInput): Promise<RenderPlan>;
  /** One queued job per camera. */
  submit(projectId: string, input: RenderInput): Promise<RenderJob[]>;
  job(jobId: string): Promise<RenderJobDetail>;
  outputs(projectId: string): Promise<CameraOutputs[]>;
  adviseSettings(projectId: string): Promise<RequestOutcome>;
  vantage(projectId: string): Promise<VantageState>;
  openVantage(projectId: string): Promise<VantageState>;
}

/** pictures (T8), on member `pictures`. */
export interface PicturesAreaMethods {
  sources(projectId: string): Promise<PictureSource[]>;
  make(projectId: string, input: MakePictureInput): Promise<MakePictureOutcome>;
  relabelAsConcept(pictureId: string): Promise<Picture>;
}

/** film (T8), member `film`. */
export interface FilmMethods {
  apps(): Promise<FilmApp[]>;
  open(appId: FilmAppId, projectId: string): Promise<FilmApp>;
  clips(projectId: string): Promise<Clip[]>;
  sendClipToClient(clipId: string): Promise<Clip>;
  storyboard(projectId: string): Promise<Storyboard | null>;
  moveStoryboardShot(projectId: string, shotId: string, direction: 'up' | 'down'): Promise<Storyboard>;
  pathChecks(projectId: string): Promise<PathCheck[]>;
}

/** librarySources (T10), on member `library`. Everything from outside enters through the Holding Folder. */
export interface LibrarySourcesMethods {
  source(sourceId: string): Promise<SourceDetail>;
  searchSource(sourceId: string, text: string): Promise<SourceResult[]>;
  download(resultId: string, options?: { artistPresent?: boolean }): Promise<HoldingItem>;
  checkLink(address: string): Promise<LinkCheck>;
  fetchLink(address: string, options?: { artistPresent?: boolean }): Promise<HoldingItem>;
  byHandFiles(): Promise<ByHandFile[]>;
  fileByHand(input: ByHandInput): Promise<HoldingItem>;
  holdingItem(holdingId: string): Promise<HoldingItemDetail>;
  setHoldingLicenceNote(holdingId: string, note: LicenceNote): Promise<HoldingItem>;
  folders(): Promise<LibraryFolder[]>;
  linkFolder(path: string): Promise<LibraryFolder>;
  unlinkFolder(folderId: string): Promise<void>;
}

/** libraryItems (T11), on member `library`. */
export interface LibraryItemsMethods {
  itemDetail(itemId: string): Promise<LibraryItemDetail>;
  writeLicenceNote(itemId: string, note: LicenceNote): Promise<LibraryItem>;
  promoteGenerated(itemId: string): Promise<LibraryItemDetail>;
  useInScene(itemId: string, projectId: string, options?: { placing?: 'background' | 'foreground' }): Promise<RequestOutcome>;
  searchByOwnPicture(fileName: string): Promise<LibraryMatch[]>;
}

/** hubDetails (T12), on member `hub`. */
export interface HubDetailsMethods {
  extension(extensionId: string): Promise<ExtensionDetail>;
  setExtensionSetting(extensionId: string, settingId: string, value: string | boolean): Promise<ExtensionDetail>;
  connector(connectorId: string): Promise<ConnectorDetail>;
  sdk(): Promise<SdkDocument>;
}

/** workflows (T12), member `workflows`. */
export interface WorkflowsMethods {
  list(): Promise<Workflow[]>;
  get(id: string): Promise<Workflow>;
  /** An unsaved Workflow written from one sentence. */
  draft(sentence: string): Promise<WorkflowDraft>;
  save(draft: WorkflowDraft): Promise<Workflow>;
  rename(id: string, name: string): Promise<Workflow>;
  remove(id: string): Promise<void>;
  run(id: string, projectId: string): Promise<WorkflowRun>;
  getRun(runId: string): Promise<WorkflowRun>;
  retryStep(runId: string): Promise<WorkflowRun>;
  stopRun(runId: string): Promise<WorkflowRun>;
  saveFromPlan(planId: string, name: string): Promise<Workflow>;
}

/** setup (T13), member `setup`. */
export interface SetupMethods {
  status(): Promise<SetupStatus>;
  nameSeat(input: { personName: string; workstation: string }): Promise<SetupStatus>;
  skip(stepId: string): Promise<SetupStatus>;
  finish(): Promise<SetupStatus>;
  restart(): Promise<SetupStatus>;
}

/** setup (T13) also answers `settings.about`. */
export interface AboutMethods {
  about(): Promise<AboutSeat>;
}

/** projects (T14), on member `projects`. */
export interface ProjectsAreaMethods {
  update(projectId: string, input: ProjectUpdateInput): Promise<Project>;
  folders(projectId: string): Promise<ProjectFolder[]>;
  linkFolder(projectId: string, path: string): Promise<ProjectFolder[]>;
  unlinkFolder(projectId: string, path: string): Promise<ProjectFolder[]>;
  duplicate(projectId: string, name: string): Promise<Project>;
  /** Read-only: nothing in Sthyra OS writes to Desk. */
  desk(projectId: string): Promise<DeskView>;
}

/** delivery (T14), member `delivery`. */
export interface DeliveryMethods {
  pack(projectId: string): Promise<DeliveryPack>;
  setIncluded(projectId: string, pictureId: string, included: boolean): Promise<DeliveryPack>;
  build(projectId: string, options?: { acknowledgeUnknownSources?: boolean }): Promise<DeliveryPack>;
  reviews(projectId: string): Promise<ReviewHandoff[]>;
  sendForReview(projectId: string, pictureIds: string[]): Promise<ReviewHandoff>;
}

/** Sample-only switches, so a person can see Max states without 3ds Max. Present on the sample Guard only. */
export interface DemoControls {
  setMaxConnection(projectId: string, state: MaxInstanceState): Promise<MaxStatus>;
  setMaxRunning(running: boolean): Promise<void>;
  /** Moves one locked object a little, so the next Locked Set check differs. */
  disturbLockedObject(projectId: string): Promise<void>;
  /** Another Seat (Dev on WS-02) opens this Project's scene. A note, not a refusal. */
  setSceneLock(projectId: string, on: boolean): Promise<MaxStatus>;
}

export interface GuardClient {
  /** Where the answers come from. Absent on the sample Guard. */
  readonly source?: 'sample' | 'stand-in' | 'max';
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
    /** Refused while any Change of the Project waits for approval, is applying, or waits for Keep or Reverse. */
    archive(projectId: string): Promise<Project>;
    restoreFromArchive(projectId: string): Promise<Project>;
  } & ProjectsAreaMethods;

  max: {
    status(projectId: string): Promise<MaxStatus>;
    openScenes(): Promise<OpenScene[]>;
    attach(projectId: string, fileName: string, options?: { linkScene?: boolean }): Promise<MaxStatus>;
    instances(): Promise<MaxInstance[]>;
    detach(projectId: string): Promise<MaxStatus>;
    /** Opens an Explorer scene in a new Max window. It attaches nothing. */
    launch(projectId: string, explorerItemId: string): Promise<MaxInstance>;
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
    /** "Suggested" (the three), then every group of scripted sample requests for the Project. */
    sampleRequests(projectId: string): Promise<SampleRequestGroup[]>;
  };

  changes: {
    list(projectId: string): Promise<Change[]>;
    get(changeId: string): Promise<Change>;
    record(changeId: string): Promise<ChangeRecord | null>;
  };

  proposals: ProposalsMethods;

  decisions: {
    /** Resolves when the Change reaches 'awaiting-verdict' (or is undone by the after-check). */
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
    /** After an interruption: a new session, no Standing Approvals, a new Recovery Point. */
    resume(projectId: string): Promise<Session>;
  };

  recovery: {
    /** Newest first; at most five. */
    list(projectId: string): Promise<RecoveryPoint[]>;
    take(projectId: string): Promise<RecoveryPoint>;
    preview(recoveryPointId: string): Promise<RestorePreview>;
    restore(recoveryPointId: string, options: { confirm: boolean }): Promise<RestoreOutcome>;
  };

  scene: SceneTableMethods & SceneHealthMethods & SceneVersionsMethods;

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
    briefing(projectId: string): Promise<SessionBriefing>;
  };

  lockedSet: {
    get(projectId: string): Promise<LockedSet>;
    acceptProposal(id: string): Promise<LockedSet>;
    dismissProposal(id: string): Promise<LockedSet>;
    unlock(projectId: string, objectIds: string[]): Promise<LockedSet>;
    lock(projectId: string, objectIds: string[]): Promise<LockedSet>;
    lockLayer(projectId: string, layer: string): Promise<LockedSet>;
    lockSelection(projectId: string): Promise<LockedSet>;
    check(projectId: string): Promise<LockedSetCheck>;
    /** The person takes the scene's present state as the locked state for these objects. */
    refingerprint(projectId: string, objectIds: string[], options: { confirm: boolean }): Promise<LockedSet>;
  };

  shots: {
    list(projectId: string): Promise<Shot[]>;
    setStatus(shotId: string, status: Shot['status']): Promise<Shot>;
    resolveNote(shotId: string, noteId: string): Promise<Shot>;
  } & ShotsAreaMethods;

  pictures: {
    list(projectId: string): Promise<Picture[]>;
    sendToClient(pictureId: string): Promise<Picture>;
  } & PicturesAreaMethods;

  film: FilmMethods;

  render: {
    jobs(projectId: string): Promise<RenderJob[]>;
    pool(): Promise<PoolWorkstation[]>;
    retry(jobId: string): Promise<RenderJob>;
    cancel(jobId: string): Promise<RenderJob>;
  } & RenderAreaMethods;

  library: {
    search(query: LibraryQuery): Promise<LibraryItem[]>;
    samplePictures(): Promise<SamplePicture[]>;
    searchByPicture(samplePictureId: string): Promise<LibraryMatch[]>;
    sources(): Promise<Source[]>;
    holding(): Promise<HoldingItem[]>;
    fileIntoLibrary(holdingId: string): Promise<LibraryItem>;
    discard(holdingId: string): Promise<void>;
  } & LibrarySourcesMethods &
    LibraryItemsMethods;

  hub: {
    maxPlugins(): Promise<MaxPlugin[]>;
    extensions(): Promise<Extension[]>;
    setExtensionEnabled(id: string, enabled: boolean): Promise<Extension>;
    connectors(): Promise<Connector[]>;
    signIn(id: string): Promise<Connector>;
    signOut(id: string): Promise<Connector>;
  } & HubDetailsMethods;

  workflows: WorkflowsMethods;

  setup: SetupMethods;

  settings: {
    get(): Promise<Settings>;
    setTheme(theme: Theme): Promise<Settings>;
    setDefaultSetting(setting: ProjectSetting): Promise<Settings>;
    setDefaultCap(cents: number): Promise<Settings>;
    setProjectCap(projectId: string, cents: number): Promise<Settings>;
    setRoleModel(role: RoleId, model: ModelId): Promise<Settings>;
    /** The entered text goes one way: it is never returned, kept, or written to History or Chat. */
    storeKey(keyId: string, entered: string): Promise<Settings>;
    removeKey(keyId: string): Promise<Settings>;
    standards(): Promise<Standard[]>;
    addStandard(text: string, group: StandardGroup): Promise<Standard>;
    setStandardEnabled(id: string, enabled: boolean): Promise<Standard>;
    removeStandard(id: string): Promise<void>;
  } & AboutMethods;

  delivery: DeliveryMethods;

  /** Present on the sample Guard only. Screens show "Sample states" only when it exists. */
  demo?: DemoControls;
}

/** The only surface the AI reaches. It has no approval method. */
export interface GuardTools {
  submit(request: ActionRequest): Promise<RequestOutcome>;
  checkDecision(changeId: string): Promise<DecisionStatus>;
}

export type SampleGuard = GuardClient & { tools: GuardTools; demo: DemoControls };

export interface SampleGuardOptions {
  /** Delay before every reply, in ms. Default 180. */
  latencyMs?: number;
  /** Delay between the apply steps, in ms. Default 700. */
  applyStepMs?: number;
  now?: () => Date;
  initialTheme?: Theme;
  /** Default true. With false, the Guard starts with only the `guard` step of set-up done. */
  setupComplete?: boolean;
  /** Members (`'scene'`, `'recovery'`, `'library'`, …) whose every method rejects "The Guard did not answer." `tools` is never wrapped. */
  failAreas?: string[];
}
