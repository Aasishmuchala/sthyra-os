// The kernel of the sample Guard: what every core module and every leaf area gets.
// An area file exports `create<Area>(k: Kernel)` and keeps its own data under `k.state.areas[<area name>]`.
// Everything an area does goes through here; a request for work in the scene always goes through `k.submit`.

import type { SampleGuard, SampleGuardOptions } from '../client';
import {
  GuardError,
  type ActionRequest,
  type Change,
  type ChangeItem,
  type ChatAuthor,
  type ChatBlock,
  type ChatMessage,
  type GuardErrorCode,
  type Level,
  type MaxConnection,
  type MaxInstance,
  type MaxStatus,
  type Person,
  type Project,
  type Quote,
  type Refusal,
  type RefusalCode,
  type RequestOutcome,
  type RoleId,
  type Session,
  type TaskItem,
  type TaskLink,
} from '../types';
import { Store, clone, type SceneObject, type State } from './store';
import { lockedWriteBlock, projectArchivedReason, standingApprovalEligibility } from './rules';

/** A scripted request an area adds to "More sample requests". */
export interface RegisteredRequest {
  id: string;
  projectId: string;
  label: string;
  /** The Role the reply comes from. Default: the Coordinator. */
  role?: RoleId;
  /** Runs when the person sends it; the blocks it returns are the reply. */
  run(): Promise<ChatBlock[]>;
}

/** A paid step to quote. The NDA, Connector and cap rules of `tools.submit` apply unchanged. */
export interface QuoteInput {
  projectId: string;
  role: RoleId;
  label: string;
  connectorId: string;
  amountCents: number;
  /** The step sends a picture out through the Connector. */
  sendsPicture?: boolean;
  requestedBy?: Person;
  /** Runs once, when a person accepts the Quote. */
  onRan?: (quote: Quote) => void;
}

export type QuoteResult = { status: 'quoted'; quoteId: string; warning: boolean } | { status: 'refused'; refusal: Refusal };

export interface NewTask {
  projectId: string;
  title: string;
  role: RoleId | null;
  state?: TaskItem['state'];
  progress?: number | null;
  detail?: string;
  link?: TaskLink | null;
}

/** A new object for a scene table, as an Add makes it. */
/**
 * A scene edit made outside any Change (an object added, or the sample disturbance), in the order of writes, so a
 * restore can take it out again.
 */
export type NewSceneEdit =
  | { projectId: string; kind: 'add'; objectId: string }
  | { projectId: string; kind: 'write'; objectId: string; property: string; before: string };
export type SceneEdit = NewSceneEdit & { seq: number };

export interface NewSceneObject {
  name: string;
  layer: string;
  kind?: SceneObject['kind'];
  origin?: SceneObject['origin'];
  material?: string;
  props?: Record<string, string>;
}

export interface Kernel {
  /** The live state. An area keeps its own data under `state.areas[<area name>]`. */
  state: State;
  options: SampleGuardOptions;
  /** Append and read History, `emit`, `nextId`. */
  store: Store;
  /** Now, as an ISO string. */
  now(): string;
  clock(): Date;
  /** Waits the latency, runs `fn` and answers a copy. Every public method answers through it. */
  reply<T>(fn: () => T): Promise<T>;
  wait(ms: number): Promise<void>;
  fail(code: GuardErrorCode, message: string, details?: { objectNames?: string[]; [key: string]: unknown }): never;
  /** This Seat's person. */
  person(): Person;
  /** Throws `not-found`. */
  project(id: string): Project;
  /** Throws `project-archived` when the Project is archived (rule AR): nothing writes its scene or its records then. */
  requireNotArchived(projectId: string): Project;
  /** Throws `max-unavailable` with the plain reason when the Project's 3ds Max is not free (rule MX). */
  requireMax(projectId: string): void;
  /** The Project's scene table, live. */
  objects(projectId: string): SceneObject[];
  /** The very path `tools.submit` takes, without its latency. Call it inside `reply`. */
  submit(request: ActionRequest): RequestOutcome;
  /** Builds a Quote under the NDA, Connector and cap rules; `onRan` runs when it is accepted. */
  quote(input: QuoteInput): QuoteResult;
  /** Appends a chat message. */
  say(projectId: string, author: ChatAuthor, blocks: ChatBlock[]): ChatMessage;
  task: {
    add(input: NewTask): TaskItem;
    update(id: string, patch: Partial<Omit<TaskItem, 'id' | 'projectId'>>): TaskItem;
  };
  /** The Project card's last activity. */
  touch(projectId: string, text: string): void;
  /** Called after every state change of a Change, including its creation. Returns an unsubscribe. */
  onChange(listener: (change: Change) => void): () => void;
  /** Called after every state change of a Quote, including its creation. Returns an unsubscribe. */
  onQuote(listener: (quote: Quote) => void): () => void;
  /** The assembled Guard, for calling another area's public methods from inside a method. Never while areas are created. */
  guard(): SampleGuard;
  /** Adds scripted requests under a group of "More sample requests". */
  registerRequests(group: string, requests: RegisteredRequest[]): void;
  /** The live Change, or `not-found`. */
  change(id: string): Change;
  /** The live Quote, or `not-found`. */
  quoteOf(id: string): Quote;
  /** The Project's current session. */
  session(projectId: string): Session;
  /** An area's own data, created on first use. */
  area<T>(name: string, init: () => T): T;
  /** Adds objects to a Project's scene table (an Add) and returns them. */
  addObjects(projectId: string, objects: NewSceneObject[]): SceneObject[];
  /** Whether a waiting Quote's step sends a picture out of the studio (so it can never run on an NDA Project). */
  quoteSendsPictureOut(quoteId: string): boolean;
}

/** What the core modules share beyond the kernel. Areas see only `Kernel`. */
export interface Core extends Kernel {
  latencyMs: number;
  applyStepMs: number;
  notifyChange(change: Change): void;
  notifyQuote(quote: Quote): void;
  setGuard(guard: SampleGuard): void;
  /** Every registered request, in the order registered. */
  registered: { group: string; request: RegisteredRequest }[];
  /** onRan callbacks of Quotes made through `quote`. */
  quoteRan: Record<string, (quote: Quote) => void>;
  /** Quotes whose step sends a picture out, so acceptance can check NDA again with the same facts. */
  quoteSendsPicture: Record<string, true>;
  /** The Extension Command each Quote was made for, so acceptance can check the Extension again. */
  quoteAction: Record<string, string>;
  /** Records a scene edit made outside any Change, marked in the order of writes. */
  recordSceneEdit(edit: NewSceneEdit): void;
  /** The scene edits made outside any Change, oldest first. */
  sceneEdits(): SceneEdit[];
  /** The 3ds Max connection of a Project, derived from its window and whether Max runs. */
  maxConnection(projectId: string): MaxConnection;
  /** Why the Project's 3ds Max is not free, as a refusal, or null when it is free. */
  maxProblem(projectId: string): { code: RefusalCode; reason: string } | null;
  maxStatusView(projectId: string): MaxStatus;
  instancesView(): MaxInstance[];
  /** The next number in the order of Recovery Points and applied Changes. */
  mark(id: string): void;
  lockedCount(projectId: string): number;
  projectView(project: Project): Project;
  sceneObject(projectId: string, id: string): SceneObject;
  liveItems(change: Change): ChangeItem[];
  changeView(change: Change): Change;
  syncTasks(change: Change): void;
  addTaskFor(change: Change): void;
  recordRefusal(
    projectId: string,
    refusal: Refusal,
    who: { person: Person; role: RoleId | null; level: Level | null; changeId?: string | null },
    about: string,
  ): void;
}

export function createCore(state: State, store: Store, options: SampleGuardOptions): Core {
  const latencyMs = options.latencyMs ?? 180;
  const applyStepMs = options.applyStepMs ?? 700;
  const clock = options.now ?? (() => new Date());
  const changeListeners = new Set<(change: Change) => void>();
  const quoteListeners = new Set<(quote: Quote) => void>();
  let assembled: SampleGuard | null = null;

  const wait = (ms: number) => (ms > 0 ? new Promise<void>((resolve) => setTimeout(resolve, ms)) : Promise.resolve());
  const now = () => store.nowIso();

  const fail = (code: GuardErrorCode, message: string, details?: { objectNames?: string[]; [key: string]: unknown }): never => {
    throw new GuardError(code, message, details);
  };

  const project = (id: string): Project => {
    const found = state.projects.find((p) => p.id === id);
    if (!found) fail('not-found', `There is no Project with the id ${id}.`);
    return found!;
  };

  const person = (): Person => (state.seats.find((s) => s.current) ?? state.seats[0]).person;

  const session = (projectId: string): Session => {
    let found = state.sessions.find((s) => s.projectId === projectId);
    if (!found) {
      found = {
        id: store.nextId('other', 'session'),
        projectId,
        startedAt: now(),
        recoveryPoint: null,
        standingApprovals: [],
        state: 'active',
        recoveryPointId: null,
      };
      state.sessions.push(found);
    }
    return found;
  };

  const touch = (projectId: string, text: string): void => {
    const p = state.projects.find((x) => x.id === projectId);
    if (!p) return;
    p.lastActivityAt = now();
    p.lastActivityText = text;
    store.emit(['projects'], projectId);
  };

  const inProject = (fileName: string | null) =>
    fileName !== null && state.explorer.some((e) => e.section === 'scenes' && e.name === fileName);

  const instancesView = (): MaxInstance[] =>
    state.maxRunning
      ? state.maxWindows.map((w) => ({
          id: w.id,
          maxVersion: w.maxVersion,
          fileName: w.fileName,
          path: w.path,
          state: w.state,
          inProject: inProject(w.fileName),
          attachedToProjectId: w.attachedToProjectId,
          openElsewhere: w.openElsewhere,
        }))
      : [];

  const maxConnection = (projectId: string): MaxConnection => {
    const p = project(projectId);
    if (!state.maxRunning || !p.attachedScene) return 'not-connected';
    return state.maxWindows.find((w) => w.attachedToProjectId === projectId)?.state ?? 'not-connected';
  };

  const maxProblem = (projectId: string): { code: RefusalCode; reason: string } | null => {
    const p = project(projectId);
    if (!p.attachedScene) {
      return { code: 'max-not-connected', reason: `3ds Max is not connected. ${p.name} has no Attached Scene.` };
    }
    switch (maxConnection(projectId)) {
      case 'connected':
        return null;
      case 'busy': {
        const busy = state.maxStatus[projectId]?.busyText ?? 'it is working.';
        return { code: 'max-busy', reason: `3ds Max is busy: ${busy} Sthyra OS waits and never interrupts it. Ask again when it is free.` };
      }
      case 'dialog-waiting':
        return { code: 'max-dialog', reason: 'A dialog is waiting in 3ds Max. Answer it there, then ask again.' };
      case 'not-responding':
        return { code: 'max-not-responding', reason: '3ds Max is not responding. Nothing was sent.' };
      default:
        return { code: 'max-not-connected', reason: '3ds Max is not running. Open it, then ask again.' };
    }
  };

  const maxStatusView = (projectId: string): MaxStatus => {
    const p = project(projectId);
    const stored = state.maxStatus[projectId];
    const connection = maxConnection(projectId);
    stored.connection = connection;
    stored.attachedScene = p.attachedScene;
    return { ...stored, connection, attachedScene: p.attachedScene, instances: instancesView(), maxRunning: state.maxRunning };
  };

  const lockedCount = (projectId: string): number => {
    const known = state.scene.filter((o) => o.projectId === projectId && o.locked).length;
    return known + (state.lockedSets[projectId]?.unknownLocked ?? 0);
  };

  const sceneObject = (projectId: string, id: string): SceneObject => {
    const object = state.scene.find((o) => o.id === id && o.projectId === projectId);
    if (!object) fail('not-found', `There is no object ${id} in this Project's scene.`);
    return object!;
  };

  /** A Change's items with the Locked Set and the before values as they are in the scene table now. */
  const liveItems = (change: Change): ChangeItem[] =>
    change.items.map((item) => {
      const object = state.scene.find((o) => o.id === item.objectId && o.projectId === change.projectId);
      return object ? { ...item, before: object.props[item.property] ?? item.before, locked: object.locked } : item;
    });

  /**
   * A Change as it reads now: lock markers and Standing Approval eligibility come from live state, by the same
   * rule used when it was built and again in approve. Before values stay as recorded until approve re-reads them.
   */
  const changeView = (change: Change): Change => {
    const live = liveItems(change);
    const items = change.items.map((item, i) => ({ ...item, locked: live[i].locked }));
    return { ...change, items, standingApproval: standingApprovalEligibility(change.kind, items) };
  };

  const syncTasks = (change: Change): void => {
    for (const [taskId, changeId] of Object.entries(state.taskChange)) {
      if (changeId !== change.id) continue;
      const task = state.tasks.find((t) => t.id === taskId);
      if (!task) continue;
      switch (change.state) {
        case 'awaiting-approval':
          task.state = 'waiting';
          task.detail = 'Waiting for your decision';
          task.progress = null;
          break;
        case 'applying':
          task.state = 'running';
          task.progress = change.applyProgress ? change.applyProgress.step / (change.applyProgress.of + 1) : null;
          task.detail = change.applyProgress?.label;
          break;
        case 'awaiting-verdict':
          task.state = 'done';
          task.progress = 1;
          task.finishedAt = now();
          task.detail = 'Waiting for Keep or Reverse';
          break;
        case 'kept':
          task.state = 'done';
          task.progress = 1;
          task.detail = 'Kept';
          break;
        case 'reversed':
          task.state = 'done';
          task.progress = 1;
          task.detail = change.reversedVia === 'recovery-point' ? 'Reversed by a Recovery Point' : 'Reversed';
          break;
        case 'rejected':
          task.state = 'done';
          task.progress = null;
          task.finishedAt = now();
          task.detail = 'Rejected. Nothing changed in the scene.';
          break;
      }
    }
  };

  const addTask = (input: NewTask): TaskItem => {
    const task: TaskItem = {
      id: store.nextId('other', 'task'),
      projectId: input.projectId,
      title: input.title,
      role: input.role,
      state: input.state ?? 'waiting',
      progress: input.progress ?? null,
      startedAt: now(),
      detail: input.detail,
      link: input.link ?? null,
    };
    state.tasks.unshift(task);
    if (task.link?.kind === 'change') state.taskChange[task.id] = task.link.id;
    store.emit(['tasks'], input.projectId);
    return task;
  };

  const addTaskFor = (change: Change): void => {
    addTask({
      projectId: change.projectId,
      title: change.title,
      role: change.role,
      detail: 'Waiting for your decision',
      link: { kind: 'change', id: change.id },
    });
    syncTasks(change);
  };

  const say = (projectId: string, author: ChatAuthor, blocks: ChatBlock[]): ChatMessage => {
    const message: ChatMessage = { id: store.nextId('message', 'msg'), projectId, at: now(), author, blocks };
    state.messages.push(message);
    store.emit(['conversation'], projectId);
    return message;
  };

  const recordRefusal: Core['recordRefusal'] = (projectId, refusal, who, about) => {
    store.appendHistory({
      projectId,
      kind: 'refusal',
      summary: refusal.reason,
      person: who.person.name,
      role: who.role,
      level: who.level,
      changeId: who.changeId ?? null,
    });
    store.emit(['history'], projectId);
    touch(projectId, `Refused by the Guard: ${about}`);
  };

  const notInstalled = (): never => {
    throw new Error('The sample Guard is still being assembled.');
  };

  const core: Core = {
    state,
    options,
    store,
    latencyMs,
    applyStepMs,
    now,
    clock,
    wait,
    async reply<T>(fn: () => T): Promise<T> {
      await wait(latencyMs);
      return clone(fn());
    },
    fail,
    person,
    project,
    requireNotArchived(projectId) {
      const p = project(projectId);
      if (p.archived) fail('project-archived', projectArchivedReason(p.name));
      return p;
    },
    requireMax(projectId) {
      const problem = maxProblem(projectId);
      if (problem) fail('max-unavailable', problem.reason, { refusalCode: problem.code });
    },
    objects: (projectId) => state.scene.filter((o) => o.projectId === projectId),
    submit: notInstalled,
    quote: notInstalled,
    say,
    task: {
      add: addTask,
      update(id, patch) {
        const task = state.tasks.find((t) => t.id === id);
        if (!task) fail('not-found', `There is no Task ${id}.`);
        Object.assign(task!, patch);
        store.emit(['tasks'], task!.projectId);
        return task!;
      },
    },
    touch,
    onChange(listener) {
      changeListeners.add(listener);
      return () => changeListeners.delete(listener);
    },
    onQuote(listener) {
      quoteListeners.add(listener);
      return () => quoteListeners.delete(listener);
    },
    guard() {
      if (!assembled) throw new Error('The sample Guard is still being assembled; call k.guard() only from inside a method.');
      return assembled;
    },
    registerRequests(group, requests) {
      for (const request of requests) core.registered.push({ group, request });
    },
    change(id) {
      const found = state.changes.find((c) => c.id === id);
      if (!found) fail('not-found', `There is no Change ${id}.`);
      return found!;
    },
    quoteOf(id) {
      const found = state.quotes.find((q) => q.id === id);
      if (!found) fail('not-found', `There is no Quote ${id}.`);
      return found!;
    },
    session,
    area<T>(name: string, init: () => T): T {
      if (!(name in state.areas)) state.areas[name] = init();
      return state.areas[name] as T;
    },
    quoteSendsPictureOut(quoteId) {
      return core.quoteSendsPicture[quoteId] === true;
    },
    addObjects(projectId, objects) {
      core.requireNotArchived(projectId);
      const added = objects.map((o): SceneObject => {
        const id = store.nextId('other', 'obj');
        return {
          id,
          projectId,
          name: o.name,
          layer: o.layer,
          locked: false,
          kind: o.kind ?? 'geometry',
          origin: o.origin ?? 'merged-asset',
          fingerprint: null,
          props: {
            Material: o.material ?? 'None',
            Layer: o.layer,
            Position: '0, 0, 0',
            Rotation: '0, 0, 0',
            Scale: '100, 100, 100',
            ...o.props,
          },
        };
      });
      state.scene.push(...added);
      for (const o of added) core.recordSceneEdit({ projectId, kind: 'add', objectId: o.id });
      const p = project(projectId);
      if (p.objectCount !== null) p.objectCount += added.length;
      // The attached window's count follows, so attaching the same scene again keeps the counts in step.
      const window = state.maxWindows.find((w) => w.attachedToProjectId === projectId);
      if (window) window.objectCount += added.length;
      store.emit(['scene', 'projects'], projectId);
      return added;
    },

    notifyChange(change) {
      for (const listener of [...changeListeners]) listener(change);
    },
    notifyQuote(quote) {
      for (const listener of [...quoteListeners]) listener(quote);
    },
    setGuard(guard) {
      assembled = guard;
    },
    registered: [],
    quoteRan: {},
    quoteSendsPicture: {},
    quoteAction: {},
    recordSceneEdit(edit) {
      state.counters.sequence += 1;
      core.sceneEdits().push({ ...edit, seq: state.counters.sequence });
    },
    sceneEdits: () => core.area<SceneEdit[]>('sceneEdits', () => []),
    maxConnection,
    maxProblem,
    maxStatusView,
    instancesView,
    mark(id) {
      state.counters.sequence += 1;
      state.sequence[id] = state.counters.sequence;
    },
    lockedCount,
    projectView: (p) => ({ ...p, lockedSetCount: lockedCount(p.id) }),
    sceneObject,
    liveItems,
    changeView,
    syncTasks,
    addTaskFor,
    recordRefusal,
  };
  return core;
}

/** The targets of a Change that the Locked Set refuses now: by its kind, or by the property each item writes. */
export function lockedTargets(core: Core, change: Change): string[] {
  return lockedWriteBlock(
    change.kind,
    core.liveItems(change).map((i) => ({ name: i.objectName, locked: i.locked, property: i.property })),
  );
}

/** What an area's by-id read answers until the area is built: nothing has that id yet. */
export function notFound(k: Kernel, what: string, id: string): Promise<never> {
  return k.reply(() => k.fail('not-found', `There is no ${what} ${id}.`));
}
