// The sample Guard: an in-memory implementation of GuardClient and GuardTools on sample data.
// Nothing here talks to 3ds Max. The rules follow the plan's C9.

import type { SampleGuard, SampleGuardOptions, SendInput } from '../client';
import {
  GuardError,
  type ActionRequest,
  type Change,
  type ChangeItem,
  type ChangeKind,
  type ChatBlock,
  type ChatMessage,
  type Connector,
  type Conversation,
  type HistoryQuery,
  type Level,
  type LibraryItem,
  type LockedSet,
  type MediaRef,
  type Person,
  type Picture,
  type Plan,
  type Project,
  type Quote,
  type Refusal,
  type RefusalCode,
  type RequestOutcome,
  type Session,
  type Settings,
  type SpendSummary,
  type StandingApproval,
  type SuggestedRequest,
} from '../types';
import { applyStepLabels, changeKindLabels, roleLabels } from '../labels';
import { formatUsd, percentOfCap, spendStatus } from '../money';
import { formatBytes } from '../../lib/format';
import {
  FREE_SCRIPT_NOT_REVERSIBLE,
  INVALID_AMOUNT_REASON,
  SET_ASIDE_LAYER,
  capReason,
  changeActivityText,
  changeTitle,
  classify,
  exceedsCap,
  extensionOffReason,
  historyMatches,
  isValidAmount,
  lockedSetBlock,
  lockedSetReason,
  ndaReason,
  needsScene,
  noSceneReason,
  padId,
  planStepStatus,
  propertyFor,
  propertyKind,
  quoteWarning,
  scopeProperty,
  standingApprovalCovers,
  standingApprovalEligibility,
  unknownConnectorReason,
  connectorUsable,
  connectorUnavailableReason,
  unknownObjectReason,
  unknownPropertyReason,
  type StandingScope,
} from './rules';
import { Store, clone, type SceneObject, type State } from './store';
import { SCENARIOS, type Scenario } from './scenarios';
import { makeClock, media } from './data/clock';
import { seedSeats } from './data/seats';
import {
  seedFolderScans,
  seedMaxStatus,
  seedOpenScenes,
  seedProjects,
  seedSampleFolders,
  seedSpendLines,
} from './data/projects';
import { seedLockedSets, seedScene } from './data/scene';
import { makeRecord, seedChanges, seedRecords } from './data/changes';
import { seedMessages, seedPlans, seedQuotes } from './data/conversation';
import { seedHistory } from './data/history';
import { seedRules } from './data/rules';
import { seedExplorer } from './data/explorer';
import { seedTaskChange, seedTasks } from './data/tasks';
import { seedShots } from './data/shots';
import { CONCEPT_REASON, seedPictures } from './data/pictures';
import { seedPool, seedRenderJobs } from './data/render';
import { HOLDING_RESULTS, seedHolding, seedLibrary, seedPictureMatches, seedSamplePictures } from './data/library';
import { seedConnectors, seedExtensions, seedMaxPlugins } from './data/hub';
import { seedKeys, seedRoles } from './data/settings';

export type { SampleGuard, SampleGuardOptions } from '../client';

const APPLY_STEPS = applyStepLabels;

const ACTION_TEXT: Record<string, string> = {
  'scene.summary': 'summarise the scene',
  'objects.list': 'list the objects',
  'selection.read': 'read the selection',
  'object.details': "read an object's details",
  'material.details': "read a material's details",
  'cameras.list': 'list the cameras',
  'lights.list': 'list the lights',
  'render-settings.read': 'read the render settings',
  'scene.dependencies': 'list the files the scene depends on',
  'viewport.grab': 'grab the viewport',
  'region.render': 'render a region',
  'files.list': 'list the Project files',
  'spend.summary': "summarise this month's spend",
  'material.create': 'create a material',
  'light.create': 'create a light',
  'camera.create': 'create a camera',
  'object.create': 'create an object',
  'asset.merge': 'merge an asset onto a Sthyra layer',
  'layer.create': 'create a layer',
  'scene.save-as-version': 'save the scene as a new version',
  'picture.generate': 'make a picture',
};

function seedState(now: Date, initialTheme: SampleGuardOptions['initialTheme']): { state: State; c: ReturnType<typeof makeClock> } {
  const c = makeClock(now);
  const projects = seedProjects(c);
  const changes = seedChanges(c);
  const state: State = {
    seats: seedSeats(c),
    projects,
    spendLines: seedSpendLines(),
    maxStatus: seedMaxStatus(projects),
    openScenes: seedOpenScenes(),
    scene: seedScene(),
    explorer: seedExplorer(c),
    tasks: seedTasks(c),
    taskChange: seedTaskChange(),
    messages: seedMessages(c),
    plans: seedPlans(),
    quotes: seedQuotes(c),
    changes,
    records: seedRecords(changes),
    sessions: projects.map((p, i) => ({
      id: padId('session', 40 + i),
      projectId: p.id,
      startedAt: p.id === 'veranza' ? c.min(45) : c.h(3),
      recoveryPoint: p.attachedScene
        ? { fileName: p.attachedScene.fileName.replace('.max', '_recovery_01.max'), takenAt: p.id === 'veranza' ? c.min(45) : c.h(3) }
        : null,
      standingApprovals: [],
    })),
    rules: seedRules(c),
    lockedSets: seedLockedSets(c),
    shots: seedShots(c),
    pictures: seedPictures(c),
    renderJobs: seedRenderJobs(c),
    pool: seedPool(),
    library: seedLibrary(c),
    holding: seedHolding(c),
    samplePictures: seedSamplePictures(),
    pictureMatches: seedPictureMatches(),
    maxPlugins: seedMaxPlugins(),
    extensions: seedExtensions(c),
    connectors: seedConnectors(),
    keys: seedKeys(c),
    roles: seedRoles(),
    defaultSetting: 'cloud-allowed',
    defaultCapCents: 10000,
    theme: initialTheme ?? 'light',
    sampleFolders: seedSampleFolders(),
    folderScans: seedFolderScans(),
    counters: { change: 148, quote: 32, message: 1000, history: 1000, other: 1 },
  };
  return { state, c };
}

function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'project'
  );
}

export function createSampleGuard(options: SampleGuardOptions = {}): SampleGuard {
  const latencyMs = options.latencyMs ?? 180;
  const applyStepMs = options.applyStepMs ?? 700;
  const clock = options.now ?? (() => new Date());
  const { state } = seedState(clock(), options.initialTheme);
  const store = new Store(state, seedHistory(makeClock(clock())), clock);
  /** Which scenario made which Quote, for the follow-up on accept. */
  const quoteScenario: Record<string, string> = {};

  const wait = (ms: number) =>
    ms > 0 ? new Promise<void>((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
  const now = () => store.nowIso();

  /** Every reply arrives after the latency and is a copy. */
  async function reply<T>(fn: () => T): Promise<T> {
    await wait(latencyMs);
    return clone(fn());
  }

  // ---------- lookups ----------

  function currentPerson(): Person {
    const seat = state.seats.find((s) => s.current) ?? state.seats[0];
    return seat.person;
  }

  function projectOrThrow(id: string): Project {
    const project = state.projects.find((p) => p.id === id);
    if (!project) throw new GuardError('not-found', `There is no Project with the id ${id}.`);
    return project;
  }

  function lockedCount(projectId: string): number {
    const known = state.scene.filter((o) => o.projectId === projectId && o.locked).length;
    return known + (state.lockedSets[projectId]?.unknownLocked ?? 0);
  }

  function projectView(project: Project): Project {
    return { ...project, lockedSetCount: lockedCount(project.id) };
  }

  function sceneObject(projectId: string, id: string): SceneObject {
    const object = state.scene.find((o) => o.id === id && o.projectId === projectId);
    if (!object) throw new GuardError('not-found', `There is no object ${id} in this Project's scene.`);
    return object;
  }

  function changeOrThrow(id: string): Change {
    const change = state.changes.find((c) => c.id === id);
    if (!change) throw new GuardError('not-found', `There is no Change ${id}.`);
    return change;
  }

  function quoteOrThrow(id: string): Quote {
    const quote = state.quotes.find((q) => q.id === id);
    if (!quote) throw new GuardError('not-found', `There is no Quote ${id}.`);
    return quote;
  }

  function sessionFor(projectId: string): Session {
    let session = state.sessions.find((s) => s.projectId === projectId);
    if (!session) {
      session = {
        id: store.nextId('other', 'session'),
        projectId,
        startedAt: now(),
        recoveryPoint: null,
        standingApprovals: [],
      };
      state.sessions.push(session);
    }
    return session;
  }

  function connectorName(id: string): string {
    return state.connectors.find((c) => c.id === id)?.name ?? id;
  }

  /** The Project card follows the Guard: every Change state, Quote decision and refusal moves it. */
  function touchProject(projectId: string, text: string): void {
    const project = state.projects.find((p) => p.id === projectId);
    if (!project) return;
    project.lastActivityAt = now();
    project.lastActivityText = text;
    store.emit(['projects'], projectId);
  }

  /** A Change's items with the Locked Set and the before values as they are in the scene table now. */
  function liveItems(change: Change): ChangeItem[] {
    return change.items.map((item) => {
      const object = state.scene.find((o) => o.id === item.objectId && o.projectId === change.projectId);
      return object ? { ...item, before: object.props[item.property] ?? item.before, locked: object.locked } : item;
    });
  }

  /**
   * A Change as it reads now: lock markers and Standing Approval eligibility come from live state, by the same
   * rule used when it was built and again in approve. Before values stay as recorded until approve re-reads them.
   */
  function changeView(change: Change): Change {
    const live = liveItems(change);
    const items = change.items.map((item, i) => ({ ...item, locked: live[i].locked }));
    return { ...change, items, standingApproval: standingApprovalEligibility(change.kind, items) };
  }

  function scopeOfChange(change: Change): StandingScope {
    return {
      kind: change.kind,
      requestKind: change.requestKind,
      action: change.action,
      property: scopeProperty(change.items),
      objectIds: change.group.objectIds,
    };
  }

  function scopeOfApproval(approval: StandingApproval): StandingScope {
    return {
      kind: approval.kind,
      requestKind: approval.requestKind,
      action: approval.action,
      property: approval.property,
      objectIds: approval.group.objectIds,
    };
  }

  /** The sample region renders: the pictures that show a group in a given material. */
  function regionMedia(projectId: string, objectIds: string[], material: string | undefined): MediaRef | null {
    if (!material || objectIds.length === 0) return null;
    const wall = ['obj-vz-2041', 'obj-vz-2042', 'obj-vz-2043'];
    const soffit = ['obj-al-1101', 'obj-al-1102'];
    if (projectId === 'veranza' && objectIds.every((id) => wall.includes(id))) {
      if (material.startsWith('Terracotta')) return media('ba-before.jpg', 'West facade in ribbed terracotta, region render');
      if (material === 'Travertine_Veranza_01') return media('ba-after.jpg', 'West facade in travertine, region render');
    }
    if (projectId === 'alder' && objectIds.every((id) => soffit.includes(id))) {
      if (material === 'Timber_Dark_Stain') return media('ba2-before.jpg', 'Courtyard soffit in dark stain, region render');
      if (material === 'Oak_Slat_Natural') return media('ba2-after.jpg', 'Courtyard soffit in natural oak, region render');
    }
    return null;
  }

  function syncTasks(change: Change): void {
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
          task.detail = 'Reversed';
          break;
        case 'rejected':
          task.state = 'done';
          task.progress = null;
          task.finishedAt = now();
          task.detail = 'Rejected. Nothing changed in the scene.';
          break;
      }
    }
  }

  function addTaskFor(change: Change): void {
    const id = store.nextId('other', 'task');
    state.tasks.unshift({
      id,
      projectId: change.projectId,
      title: change.title,
      role: change.role,
      state: 'waiting',
      progress: null,
      startedAt: now(),
      detail: 'Waiting for your decision',
    });
    state.taskChange[id] = change.id;
    syncTasks(change);
  }

  function appendMessage(projectId: string, author: ChatMessage['author'], blocks: ChatBlock[]): ChatMessage {
    const message: ChatMessage = { id: store.nextId('message', 'msg'), projectId, at: now(), author, blocks };
    state.messages.push(message);
    return message;
  }

  // ---------- the rules of tools.submit ----------

  /** Writes a refusal to History and moves the Project card. Every refusal goes through here. */
  function recordRefusal(
    projectId: string,
    refusal: Refusal,
    who: { person: Person; role: ActionRequest['role']; level: Level | null; changeId?: string | null },
    about: string,
  ): void {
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
    touchProject(projectId, `Refused by the Guard: ${about}`);
  }

  function lookRows(request: ActionRequest, project: Project, level: Level): { label: string; value: string }[] {
    const action = request.action;
    if (action === 'selection.read') {
      const names = state.maxStatus[project.id]?.selection.names ?? [];
      return names.map((name) => {
        const object = state.scene.find((o) => o.projectId === project.id && o.name === name);
        return { label: name, value: object?.props.Material ?? 'Unknown' };
      });
    }
    if (action === 'object.details') {
      return (request.objectIds ?? []).flatMap((id) => {
        const o = sceneObject(project.id, id);
        return [
          { label: o.name, value: `Material ${o.props.Material}` },
          { label: 'Layer', value: o.layer },
          { label: 'Position', value: o.props.Position ?? 'Not set' },
          { label: 'In the Locked Set', value: o.locked ? 'Yes' : 'No' },
        ];
      });
    }
    if (action === 'spend.summary') {
      const lines = state.spendLines[project.id] ?? [];
      return [
        ...lines.map((l) => ({ label: l.label, value: formatUsd(l.cents) })),
        { label: 'Total', value: `${formatUsd(project.spendCents)} of ${formatUsd(project.capCents)}` },
      ];
    }
    if (action === 'files.list') {
      return state.explorer
        .filter((e) => e.projectId === project.id && e.section === 'references')
        .map((e) => ({ label: e.name, value: `${e.type.toUpperCase()} · ${formatBytes(e.sizeBytes)}` }));
    }
    if (action === 'scene.summary') {
      return [
        { label: 'Attached Scene', value: project.attachedScene?.fileName ?? 'None' },
        { label: 'Objects', value: String(project.objectCount ?? 0) },
        { label: 'Locked Set', value: `${lockedCount(project.id)} objects` },
        { label: 'Renderer', value: project.attachedScene?.renderer ?? 'None' },
      ];
    }
    if (action === 'matforge.find-closest') {
      return [
        { label: 'Closest material', value: 'Travertine, honed' },
        { label: 'Alike', value: '92%' },
      ];
    }
    if (request.requestKind === 'extension-command') {
      return [{ label: action, value: 'Done on sample data' }];
    }
    if (level === 'add') {
      return [{ label: 'Created', value: request.values?.name ?? `New ${action.split('.')[0]}` }];
    }
    return [{ label: ACTION_TEXT[action] ?? action, value: 'Done on sample data' }];
  }

  function afterValue(kind: Change['kind'], values: Record<string, string> | undefined): string {
    switch (kind) {
      case 'assign-material':
        return values?.material ?? 'New material';
      case 'transform':
        return values?.position ?? 'Moved';
      case 'reshape':
        return values?.shape ?? 'Reshaped, as a modifier on top';
      case 'set-aside':
        return SET_ASIDE_LAYER;
      case 'relink-paths':
        return values?.path ?? 'Relinked path';
      case 'free-script':
        return 'Unknown until it runs';
      default:
        return values?.value ?? 'Changed';
    }
  }

  function isPropertySet(request: ActionRequest): boolean {
    return request.requestKind === 'typed-action' && request.action === 'property.set';
  }

  /** A plain title for a request's Change. `property.set` names the property it writes. */
  function titleFor(request: ActionRequest, kind: ChangeKind, objectNames: string[]): string {
    if (!isPropertySet(request)) return changeTitle(kind, objectNames, request.values);
    if (kind === 'assign-material') {
      return changeTitle(kind, objectNames, { ...request.values, material: request.values?.value ?? 'a material' });
    }
    return changeTitle('set-property', objectNames, request.values);
  }

  function buildChange(request: ActionRequest, project: Project, objects: SceneObject[], person: Person, kind: ChangeKind): Change {
    const property = isPropertySet(request) ? (request.values?.property ?? 'Value') : propertyFor(kind, request.values);
    const after = isPropertySet(request) ? (request.values?.value ?? 'Changed') : afterValue(kind, request.values);
    const items: ChangeItem[] = objects.map((o) => ({
      objectId: o.id,
      objectName: o.name,
      property,
      before: o.props[property] ?? 'Not set',
      after,
      locked: o.locked,
    }));
    const objectIds = objects.map((o) => o.id);
    const groupName =
      request.groupName ?? (objects.length === 1 ? objects[0].name : objects.length ? `${objects.length} objects` : 'Whole scene');
    const currentMaterial = objects[0]?.props.Material;
    return {
      id: store.nextId('change', 'chg'),
      projectId: project.id,
      sceneFileName: project.attachedScene?.fileName ?? '',
      kind,
      requestKind: request.requestKind,
      action: request.action,
      title: titleFor(
        request,
        kind,
        objects.map((o) => o.name),
      ),
      requestedBy: person,
      role: request.role,
      group: { name: groupName, objectIds },
      items,
      beforeMedia: kind === 'assign-material' ? regionMedia(project.id, objectIds, currentMaterial) : null,
      afterMedia: null,
      state: 'awaiting-approval',
      applyProgress: null,
      approvalVia: null,
      decidedBy: null,
      createdAt: now(),
      decidedAt: null,
      verdictAt: null,
      recordId: null,
      reversible: false,
      notReversibleReason: kind === 'free-script' ? FREE_SCRIPT_NOT_REVERSIBLE : null,
      costCents: 0,
      standingApproval: standingApprovalEligibility(kind, items),
    };
  }

  /** Writes the new values into the scene table and the Change Record. */
  function applyChange(change: Change): void {
    for (const item of change.items) {
      const object = state.scene.find((o) => o.id === item.objectId);
      if (!object) continue;
      object.props[item.property] = item.after;
      if (item.property === 'Layer') object.layer = item.after;
    }
    if (change.kind !== 'free-script') {
      const record = makeRecord(change, now());
      state.records = state.records.filter((r) => r.changeId !== change.id);
      state.records.push(record);
      change.recordId = record.id;
      change.reversible = true;
    }
    if (change.kind === 'assign-material') {
      change.afterMedia = regionMedia(change.projectId, change.group.objectIds, change.items[0]?.after);
      if (change.id === 'chg-0147') change.afterMedia = media('ba-after.jpg', 'West facade in travertine, region render');
    }
    change.state = 'awaiting-verdict';
    change.applyProgress = null;
  }

  /**
   * The rules of tools.submit. What a request is comes from the Guard's own tables (the Typed Action table,
   * the Hub's Extension data, the scene table and the Connectors), never from what the request says about itself.
   * The request entry is written before any check that can fail.
   */
  function submitCore(request: ActionRequest): RequestOutcome {
    const project = projectOrThrow(request.projectId);
    const person = request.requestedBy ?? currentPerson();
    const classified = classify(request, state.extensions);
    const c = classified.ok ? classified.classification : null;
    const level = c?.level ?? null;
    const requestedIds = request.objectIds ?? [];
    const objects = requestedIds
      .map((id) => state.scene.find((o) => o.id === id && o.projectId === project.id))
      .filter((o): o is SceneObject => Boolean(o));
    const missing = requestedIds.filter((id) => !objects.some((o) => o.id === id));
    const property = isPropertySet(request) ? request.values?.property : undefined;
    const kind: ChangeKind | null = c?.kind ? (isPropertySet(request) ? propertyKind(property, objects) : c.kind) : null;
    const names = requestedIds.map((id) => objects.find((o) => o.id === id)?.name ?? id);
    const describe =
      request.paid?.label ??
      (kind ? titleFor(request, kind, names) : (ACTION_TEXT[request.action] ?? request.action));

    store.appendHistory({
      projectId: project.id,
      kind: 'request',
      summary: `${roleLabels[request.role]} asked: ${describe}.`,
      person: person.name,
      role: request.role,
      level,
    });
    store.emit(['history'], project.id);

    const refuse = (code: RefusalCode, reason: string, objectNames: string[] = []): RequestOutcome => {
      const refusal: Refusal = { code, reason, objectNames };
      recordRefusal(project.id, refusal, { person, role: request.role, level }, describe);
      return { status: 'refused', refusal };
    };

    // 1. Only what the Guard's tables know: a Typed Action on its list, an Extension Command in the Hub, switched on
    if (!classified.ok) return refuse(classified.code, classified.reason);
    const t = classified.classification;

    // 2. No Attached Scene
    if (needsScene(request) && !project.attachedScene) return refuse('no-attached-scene', noSceneReason(project.name));

    // 3. Only objects in the scene table
    if (missing.length > 0) {
      return refuse('unknown-object', unknownObjectReason(missing, project.attachedScene?.fileName ?? project.name), missing);
    }

    // 4. A paid step needs a positive whole amount; every Connector it uses must be one the Hub knows
    let amountCents = 0;
    if (t.paid) {
      const amount: unknown = request.paid ? request.paid.amountCents : t.priceCents;
      if (!isValidAmount(amount)) return refuse('invalid-amount', INVALID_AMOUNT_REASON);
      amountCents = amount;
    }
    const used: (string | null)[] = [];
    if (t.paid || t.connectorId) used.push(t.connectorId ?? request.paid?.connectorId ?? null);
    if (request.sendsPicture) used.push(request.sendsPicture.connectorId ?? null);
    const connectors: Connector[] = [];
    for (const id of used) {
      const connector = id ? state.connectors.find((x) => x.id === id) : undefined;
      if (!connector) return refuse('unknown-connector', unknownConnectorReason(id));
      connectors.push(connector);
    }

    // 5. Nothing leaves an NDA Project: no picture, and no Connector that is unavailable on NDA
    if (project.setting === 'nda') {
      const blocked = connectors.find((x) => !x.availableOnNda) ?? (request.sendsPicture ? connectors[connectors.length - 1] : undefined);
      if (blocked) return refuse('nda', ndaReason(project.name, blocked.name));
    }

    // 5b. Nothing goes through a Connector that is not ready or signed in
    const unavailable = connectors.find((x) => !connectorUsable(x));
    if (unavailable) return refuse('connector-unavailable', connectorUnavailableReason(unavailable));

    // 6. A paid step is always quoted, or refused at the cap
    if (t.paid) {
      const connector = connectors[0];
      if (exceedsCap(project.spendCents, amountCents, project.capCents)) {
        return refuse('cap-exceeded', capReason(amountCents, project.name, project.spendCents, project.capCents));
      }
      const label =
        request.paid?.label ??
        (t.extension && t.command ? `${t.extension.name}: ${t.command.description.replace(/\.$/, '')}` : describe);
      const quote: Quote = {
        id: store.nextId('quote', 'q'),
        projectId: project.id,
        label,
        connectorId: connector.id,
        connectorName: connector.name,
        role: request.role,
        amountCents,
        spendAfterCents: project.spendCents + amountCents,
        capCents: project.capCents,
        warning: quoteWarning(project.spendCents, amountCents, project.capCents),
        state: 'awaiting',
        createdAt: now(),
        decidedAt: null,
        decidedBy: null,
      };
      state.quotes.push(quote);
      store.appendHistory({
        projectId: project.id,
        kind: 'quote',
        summary: `Quote ${quote.id}: ${label}, ${formatUsd(amountCents)} through ${quote.connectorName}.`,
        person: person.name,
        role: request.role,
        level,
      });
      store.emit(['conversation', 'history'], project.id);
      return { status: 'quoted', quoteId: quote.id, warning: quote.warning };
    }

    // 7. Look and Add run at once
    if (t.level !== 'change') return { status: 'done', level: t.level, rows: lookRows(request, project, t.level) };

    // 8. A Change writes only a property the Guard can classify
    if (!kind) return refuse('unknown-property', unknownPropertyReason(property, names));

    // 9. The Locked Set refuses shape, position and removal, for the kind as classified
    const locked = lockedSetBlock(kind, objects);
    if (locked.length > 0) return refuse('locked-set', lockedSetReason(locked), locked);

    const change = buildChange(request, project, objects, person, kind);
    state.changes.push(change);

    // 10. Covered by a Standing Approval in this session: same kind, request kind, action and property, every
    //     target in its group, and the new Change eligible on live state
    const session = sessionFor(project.id);
    const standing = session.standingApprovals.find(
      (sa) => sa.sessionId === session.id && standingApprovalCovers(scopeOfApproval(sa), scopeOfChange(change)),
    );
    if (standing && change.standingApproval.eligible) {
      change.approvalVia = 'standing-approval';
      change.decidedBy = standing.grantedBy;
      change.decidedAt = now();
      store.appendHistory({
        projectId: project.id,
        kind: 'approval',
        summary: `Applied ${change.id} under the Standing Approval for ${changeKindLabels[kind]} on ${standing.group.name}: ${change.title}.`,
        person: standing.grantedBy.name,
        role: change.role,
        level: 'change',
        changeId: change.id,
      });
      applyChange(change);
      store.appendHistory({
        projectId: project.id,
        kind: 'change-record',
        summary: `Change Record ${change.recordId} written: ${change.title}.`,
        person: standing.grantedBy.name,
        role: change.role,
        level: 'change',
        changeId: change.id,
      });
      addTaskFor(change);
      touchProject(project.id, changeActivityText(change));
      store.emit(['changes', 'conversation', 'history', 'tasks'], project.id);
      return { status: 'applied-under-standing-approval', changeId: change.id };
    }

    // 11. Wait for a person
    addTaskFor(change);
    touchProject(project.id, changeActivityText(change));
    store.emit(['changes', 'conversation', 'tasks'], project.id);
    return { status: 'awaiting-decision', changeId: change.id };
  }

  // ---------- conversation ----------

  function scenariosForProject(projectId: string): Scenario[] {
    const own = SCENARIOS.filter((s) => s.projectId === projectId);
    if (own.length === 3) return own;
    return [
      {
        id: `${projectId}:look-selection`,
        projectId,
        label: 'What is selected in the scene?',
        role: 'coordinator',
        request: { role: 'coordinator', requestKind: 'typed-action', action: 'selection.read' },
        text: 'Here is the selection in the Attached Scene.',
        resultTitle: 'Selection and current materials',
      },
      {
        id: `${projectId}:references`,
        projectId,
        label: 'List the references in this Project',
        role: 'coordinator',
        request: { role: 'coordinator', requestKind: 'typed-action', action: 'files.list' },
        text: 'These are the references in the Project folder.',
        resultTitle: 'References',
      },
      {
        id: `${projectId}:spend`,
        projectId,
        label: "Summarise this month's spend",
        role: 'coordinator',
        request: { role: 'coordinator', requestKind: 'typed-action', action: 'spend.summary' },
        text: 'Here is what this Project has spent this month.',
        resultTitle: 'Spend this month',
      },
    ];
  }

  function conversationFor(projectId: string): Conversation {
    projectOrThrow(projectId);
    const quotes = Object.fromEntries(state.quotes.filter((q) => q.projectId === projectId).map((q) => [q.id, q]));
    const changes = Object.fromEntries(state.changes.filter((c) => c.projectId === projectId).map((c) => [c.id, changeView(c)]));
    const plans: Record<string, Plan> = {};
    for (const plan of state.plans.filter((p) => p.projectId === projectId)) {
      plans[plan.id] = {
        ...plan,
        steps: plan.steps.map((step) => ({
          ...step,
          status: planStepStatus(
            step,
            step.quoteId ? quotes[step.quoteId] : undefined,
            step.changeId ? changes[step.changeId] : undefined,
          ),
        })),
      };
    }
    return {
      projectId,
      messages: state.messages.filter((m) => m.projectId === projectId),
      plans,
      quotes,
      changes,
    };
  }

  async function send(projectId: string, input: SendInput): Promise<void> {
    const project = projectOrThrow(projectId);
    const person = currentPerson();
    const scenario = input.suggestionId
      ? scenariosForProject(projectId).find((s) => s.id === input.suggestionId)
      : undefined;
    if (input.suggestionId && !scenario) {
      throw new GuardError('not-found', `There is no suggested request ${input.suggestionId}.`);
    }
    const text = scenario ? scenario.label : input.text.trim();
    const attachments = input.attachments ?? [];
    if (!text && attachments.length === 0) throw new GuardError('invalid-input', 'A message needs text or an attachment.');

    const blocks: ChatBlock[] = attachments.map((a) => ({
      type: 'attachment',
      fileName: a.fileName,
      media: a.media,
      withheldFromAi: project.setting === 'nda',
    }));
    if (text) blocks.push({ type: 'text', text });
    appendMessage(projectId, { kind: 'person', person }, blocks);
    store.emit(['conversation'], projectId);

    await wait(latencyMs);

    if (!scenario) {
      const replyBlocks: ChatBlock[] = [
        {
          type: 'text',
          text: 'This is sample data, so I cannot act on a new request. Sthyra OS is not connected to 3ds Max yet. The suggested requests below run against the sample Guard and show how it decides.',
        },
      ];
      if (project.setting === 'nda' && attachments.length > 0) {
        replyBlocks.push({
          type: 'text',
          text: 'On an NDA Project your attached pictures stay on this workstation and are withheld from the AI.',
        });
      }
      appendMessage(projectId, { kind: 'role', role: 'coordinator' }, replyBlocks);
      store.emit(['conversation'], projectId);
      return;
    }

    const outcome = submitCore({ ...scenario.request, projectId, requestedBy: person });
    const lead: ChatBlock[] = scenario.text ? [{ type: 'text', text: scenario.text }] : [];
    let author: ChatMessage['author'] = { kind: 'role', role: scenario.role };
    let replyBlocks: ChatBlock[];
    switch (outcome.status) {
      case 'done':
        replyBlocks = [...lead, { type: 'look-result', title: scenario.resultTitle ?? 'Result', rows: outcome.rows }];
        break;
      case 'awaiting-decision':
        replyBlocks = [...lead, { type: 'change', changeId: outcome.changeId }];
        break;
      case 'applied-under-standing-approval':
        replyBlocks = [
          { type: 'notice', tone: 'info', text: 'Applied under your Standing Approval for this session.' },
          { type: 'change', changeId: outcome.changeId },
        ];
        break;
      case 'quoted':
        quoteScenario[outcome.quoteId] = scenario.id;
        replyBlocks = [...lead, { type: 'quote', quoteId: outcome.quoteId }];
        break;
      case 'refused':
        author = { kind: 'guard' };
        replyBlocks = [{ type: 'refusal', refusal: outcome.refusal }];
        break;
    }
    appendMessage(projectId, author, replyBlocks);
    store.emit(['conversation'], projectId);
  }

  // ---------- decisions ----------

  function outcomeBlock(change: Change, verdict: 'kept' | 'reversed' | 'rejected', text: string): void {
    appendMessage(change.projectId, { kind: 'guard' }, [{ type: 'outcome', changeId: change.id, verdict, text }]);
  }

  async function approve(changeId: string, opts: { standingApproval?: boolean } = {}): Promise<Change> {
    await wait(latencyMs);
    const change = changeOrThrow(changeId);
    if (change.state !== 'awaiting-approval') {
      throw new GuardError('invalid-state', `${change.id} is not waiting for a decision.`);
    }
    const person = currentPerson();
    const projectId = change.projectId;

    // Every check is made again on live state, now: the Extension, the Locked Set, then Standing Approval eligibility.
    if (change.requestKind === 'extension-command') {
      const dot = change.action.indexOf('.');
      const extension = dot > 0 ? state.extensions.find((e) => e.id === change.action.slice(0, dot)) : undefined;
      const known = extension?.commands.some((c) => c.id === change.action.slice(dot + 1)) ?? false;
      if (!extension || !known || !extension.enabled) {
        const refusal: Refusal = { code: 'extension-off', reason: extensionOffReason(extension?.name ?? change.action), objectNames: [] };
        recordRefusal(projectId, refusal, { person, role: change.role, level: 'change', changeId: change.id }, change.title);
        store.emit(['changes', 'conversation'], projectId);
        throw new GuardError('extension-off', refusal.reason);
      }
    }
    const live = liveItems(change);
    const locked = lockedSetBlock(
      change.kind,
      live.map((i) => ({ name: i.objectName, locked: i.locked })),
    );
    if (locked.length > 0) {
      const refusal: Refusal = { code: 'locked-set', reason: lockedSetReason(locked), objectNames: locked };
      recordRefusal(projectId, refusal, { person, role: change.role, level: 'change', changeId: change.id }, change.title);
      store.emit(['changes', 'conversation'], projectId);
      throw new GuardError('locked-set', refusal.reason, { objectNames: locked });
    }
    const eligibility = standingApprovalEligibility(change.kind, live);
    if (opts.standingApproval && !eligibility.eligible) {
      throw new GuardError(
        'standing-approval-unavailable',
        eligibility.reason ?? 'A Standing Approval is not available for this Change.',
      );
    }
    const sessionId = sessionFor(projectId).id;

    // Re-read the before values from the scene, as they are now.
    change.items = live;
    change.standingApproval = eligibility;
    change.decidedBy = person;
    change.decidedAt = now();
    change.approvalVia = 'person';
    store.appendHistory({
      projectId,
      kind: 'approval',
      summary: `Approved ${change.id}: ${change.title}.`,
      person: person.name,
      role: change.role,
      level: 'change',
      changeId: change.id,
    });

    for (let step = 0; step < APPLY_STEPS.length; step += 1) {
      change.state = 'applying';
      change.applyProgress = { step: step + 1, of: APPLY_STEPS.length, label: APPLY_STEPS[step] };
      syncTasks(change);
      if (step === 0) touchProject(projectId, changeActivityText(change));
      store.emit(['changes', 'conversation', 'tasks', 'history'], projectId);
      await wait(applyStepMs);
    }

    applyChange(change);
    if (change.recordId) {
      store.appendHistory({
        projectId,
        kind: 'change-record',
        summary: `Change Record ${change.recordId} written: ${change.title}.`,
        person: person.name,
        role: change.role,
        level: 'change',
        changeId: change.id,
      });
    }

    // The Standing Approval exists only once its Change has finished applying, and only in the session it was given in.
    const session = sessionFor(projectId);
    if (opts.standingApproval && session.id === sessionId) {
      const standing: StandingApproval = {
        id: store.nextId('other', 'sa'),
        projectId,
        sessionId,
        kind: change.kind,
        requestKind: change.requestKind,
        action: change.action,
        property: scopeProperty(change.items),
        group: { name: change.group.name, objectIds: [...change.group.objectIds] },
        grantedBy: person,
        grantedAt: now(),
      };
      session.standingApprovals.push(standing);
      store.appendHistory({
        projectId,
        kind: 'standing-approval',
        summary: `Standing Approval for ${changeKindLabels[change.kind]} on ${change.group.name} (${change.group.objectIds.length} objects), until this session ends.`,
        person: person.name,
        role: change.role,
        level: 'change',
        changeId: change.id,
      });
    }
    syncTasks(change);
    appendMessage(projectId, { kind: 'guard' }, [
      {
        type: 'text',
        text: change.recordId
          ? `Applied in ${change.sceneFileName} as one undo step. Change Record ${change.recordId} is written. Keep or Reverse?`
          : `Applied in ${change.sceneFileName} as one undo step. A Free Script has no Change Record; the Recovery Point taken before it stands in.`,
      },
    ]);
    touchProject(projectId, changeActivityText(change));
    store.emit(['changes', 'conversation', 'history', 'tasks', 'session', 'max'], projectId);
    return clone(changeView(change));
  }

  async function reject(changeId: string, note?: string): Promise<Change> {
    await wait(latencyMs);
    const change = changeOrThrow(changeId);
    if (change.state !== 'awaiting-approval') {
      throw new GuardError('invalid-state', `${change.id} is not waiting for a decision.`);
    }
    const person = currentPerson();
    change.state = 'rejected';
    change.decidedBy = person;
    change.decidedAt = now();
    store.appendHistory({
      projectId: change.projectId,
      kind: 'rejection',
      summary: `Rejected ${change.id}: ${change.title}.${note ? ` Note: ${note}` : ''}`,
      person: person.name,
      role: change.role,
      level: 'change',
      changeId: change.id,
    });
    syncTasks(change);
    touchProject(change.projectId, changeActivityText(change));
    outcomeBlock(change, 'rejected', `Rejected. Nothing changed in ${change.sceneFileName}.`);
    store.emit(['changes', 'conversation', 'history', 'tasks'], change.projectId);
    return clone(changeView(change));
  }

  async function keep(changeId: string): Promise<Change> {
    await wait(latencyMs);
    const change = changeOrThrow(changeId);
    if (change.state !== 'awaiting-verdict') {
      throw new GuardError('invalid-state', `${change.id} is not waiting for Keep or Reverse.`);
    }
    const person = currentPerson();
    change.state = 'kept';
    change.verdictAt = now();
    store.appendHistory({
      projectId: change.projectId,
      kind: 'kept',
      summary: `Kept ${change.id}: ${change.title}.`,
      person: person.name,
      role: change.role,
      level: 'change',
      changeId: change.id,
    });
    syncTasks(change);
    touchProject(change.projectId, changeActivityText(change));
    outcomeBlock(
      change,
      'kept',
      change.recordId ? `Kept. Change Record ${change.recordId} is in History.` : `Kept. ${change.id} is in History.`,
    );
    store.emit(['changes', 'conversation', 'history', 'tasks'], change.projectId);
    return clone(changeView(change));
  }

  async function reverse(changeId: string, opts: { confirmDiffering?: boolean } = {}): Promise<Change> {
    await wait(latencyMs);
    const change = changeOrThrow(changeId);
    if ((change.state !== 'awaiting-verdict' && change.state !== 'kept') || !change.reversible) {
      throw new GuardError(
        'invalid-state',
        change.notReversibleReason ?? `${change.id} cannot be reversed from its current state.`,
      );
    }
    const record = state.records.find((r) => r.changeId === change.id);
    if (!record) throw new GuardError('invalid-state', `${change.id} has no Change Record.`);
    const differing = record.items.filter((item) => {
      const object = state.scene.find((o) => o.id === item.objectId);
      return object ? object.props[item.property] !== item.after : false;
    });
    if (differing.length > 0 && !opts.confirmDiffering) {
      const objectNames = [...new Set(differing.map((i) => i.objectName))];
      throw new GuardError('objects-differ', `${objectNames.join(', ')} changed again since this Change.`, { objectNames });
    }
    for (const item of record.items) {
      const object = state.scene.find((o) => o.id === item.objectId);
      if (!object) continue;
      object.props[item.property] = item.before;
      if (item.property === 'Layer') object.layer = item.before;
    }
    const person = currentPerson();
    change.state = 'reversed';
    change.verdictAt = now();
    store.appendHistory({
      projectId: change.projectId,
      kind: 'reversed',
      summary: `Reversed ${change.id}: ${change.title}.`,
      person: person.name,
      role: change.role,
      level: 'change',
      changeId: change.id,
    });
    syncTasks(change);
    touchProject(change.projectId, changeActivityText(change));
    outcomeBlock(change, 'reversed', `Reversed. The previous values are back in ${change.sceneFileName}.`);
    store.emit(['changes', 'conversation', 'history', 'tasks', 'max'], change.projectId);
    return clone(changeView(change));
  }

  async function acceptQuote(quoteId: string): Promise<Quote> {
    await wait(latencyMs);
    const quote = quoteOrThrow(quoteId);
    if (quote.state !== 'awaiting') throw new GuardError('invalid-state', `${quote.id} is not waiting.`);
    const project = projectOrThrow(quote.projectId);
    const quoteConnector = state.connectors.find((x) => x.id === quote.connectorId);
    if (quoteConnector && !connectorUsable(quoteConnector)) {
      throw new GuardError('connector-unavailable', connectorUnavailableReason(quoteConnector));
    }
    if (exceedsCap(project.spendCents, quote.amountCents, project.capCents)) {
      throw new GuardError('cap-exceeded', capReason(quote.amountCents, project.name, project.spendCents, project.capCents));
    }
    const person = currentPerson();
    project.spendCents += quote.amountCents;
    const lines = (state.spendLines[project.id] ??= []);
    const line = lines.find((l) => l.label === quote.connectorName);
    if (line) line.cents += quote.amountCents;
    else lines.push({ label: quote.connectorName, cents: quote.amountCents });
    const connector = state.connectors.find((c) => c.id === quote.connectorId);
    if (connector) connector.spendCents += quote.amountCents;
    quote.state = 'ran';
    quote.decidedAt = now();
    quote.decidedBy = person;
    quote.spendAfterCents = project.spendCents;
    quote.capCents = project.capCents;
    store.appendHistory({
      projectId: project.id,
      kind: 'spend',
      summary: `Accepted ${quote.id}: ${quote.label}, ${formatUsd(quote.amountCents)} through ${quote.connectorName}.`,
      person: person.name,
      role: quote.role,
      level: 'add',
      costCents: quote.amountCents,
    });

    const scenario = quoteScenario[quote.id] ? SCENARIOS.find((s) => s.id === quoteScenario[quote.id]) : undefined;
    if (scenario?.followUp) {
      const f = scenario.followUp;
      const picture: Picture = {
        id: store.nextId('other', 'pic'),
        projectId: project.id,
        label: f.label,
        title: f.title,
        camera: f.camera,
        media: f.media,
        madeNote: {
          sourceRender: f.sourceRender,
          service: quote.connectorName,
          model: f.label === 'concept' ? 'Sketch' : 'Relight',
          instruction: f.instruction,
          costCents: quote.amountCents,
          date: now(),
        },
        watermarked: f.label === 'concept',
        preservationFlag: null,
        canSendToClient: f.label !== 'concept',
        cannotSendReason: f.label === 'concept' ? CONCEPT_REASON : null,
        sentToClientAt: null,
      };
      state.pictures.unshift(picture);
      appendMessage(project.id, { kind: 'role', role: quote.role }, [
        { type: 'picture', pictureId: picture.id, media: picture.media, label: picture.label, caption: f.caption },
      ]);
    }
    touchProject(project.id, `${quote.label} ran for ${formatUsd(quote.amountCents)} through ${quote.connectorName}`);
    store.emit(['conversation', 'history', 'projects', 'hub', 'pictures', 'settings'], project.id);
    return clone(quote);
  }

  async function declineQuote(quoteId: string): Promise<Quote> {
    await wait(latencyMs);
    const quote = quoteOrThrow(quoteId);
    if (quote.state !== 'awaiting') throw new GuardError('invalid-state', `${quote.id} is not waiting.`);
    const person = currentPerson();
    quote.state = 'declined';
    quote.decidedAt = now();
    quote.decidedBy = person;
    store.appendHistory({
      projectId: quote.projectId,
      kind: 'quote',
      summary: `Declined Quote ${quote.id}: ${quote.label}. Nothing was spent.`,
      person: person.name,
      role: quote.role,
      level: 'add',
    });
    touchProject(quote.projectId, `Quote ${quote.id} declined. Nothing was spent`);
    store.emit(['conversation', 'history'], quote.projectId);
    return clone(quote);
  }

  // ---------- locked set ----------

  function lockedSetView(projectId: string): LockedSet {
    projectOrThrow(projectId);
    const meta = state.lockedSets[projectId];
    const toEntry = (o: SceneObject) => ({ objectId: o.id, name: o.name, layer: o.layer });
    return {
      projectId,
      count: lockedCount(projectId),
      examples: state.scene.filter((o) => o.projectId === projectId && o.locked).slice(0, 20).map(toEntry),
      unlockedRecently: meta.unlockedRecently
        .map((id) => state.scene.find((o) => o.id === id))
        .filter((o): o is SceneObject => Boolean(o))
        .map(toEntry),
      lastCheckedAt: meta.lastCheckedAt,
      lastCheckResult: meta.lastCheckResult,
      namedBy: meta.namedBy,
      proposals: meta.proposals,
    };
  }

  function findProposal(id: string) {
    for (const [projectId, meta] of Object.entries(state.lockedSets)) {
      const proposal = meta.proposals.find((p) => p.id === id);
      if (proposal) return { projectId, meta, proposal };
    }
    throw new GuardError('not-found', `There is no Locked Set proposal ${id}.`);
  }

  function ensureProjectState(project: Project): void {
    state.spendLines[project.id] ??= [];
    state.maxStatus[project.id] ??= {
      projectId: project.id,
      connection: 'not-connected',
      attachedScene: null,
      selection: { count: 0, names: [] },
      busyText: null,
    };
    state.lockedSets[project.id] ??= {
      lastCheckedAt: now(),
      lastCheckResult: 'unchanged',
      namedBy: currentPerson().name,
      unknownLocked: 0,
      unlockedRecently: [],
      proposals: [],
    };
    sessionFor(project.id);
  }

  function newProject(name: string, setting: Project['setting'], capCents: number, folder: string, activity: string): Project {
    let id = slugify(name);
    if (state.projects.some((p) => p.id === id)) {
      let n = 2;
      while (state.projects.some((p) => p.id === `${id}-${n}`)) n += 1;
      id = `${id}-${n}`;
    }
    const project: Project = {
      id,
      name,
      setting,
      folder,
      attachedScene: null,
      objectCount: null,
      lockedSetCount: 0,
      capCents,
      spendCents: 0,
      lastActivityAt: now(),
      lastActivityText: activity,
      cover: null,
    };
    state.projects.push(project);
    ensureProjectState(project);
    return project;
  }

  function sortedProjects(): Project[] {
    return [...state.projects].sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));
  }

  function settingsView(): Settings {
    return {
      keys: state.keys,
      defaultSetting: state.defaultSetting,
      defaultCapCents: state.defaultCapCents,
      warnAtPercent: 80,
      roles: state.roles,
      theme: state.theme,
      seats: state.seats,
      projectCaps: sortedProjects().map((p) => ({
        projectId: p.id,
        name: p.name,
        capCents: p.capCents,
        spendCents: p.spendCents,
      })),
    };
  }

  // ---------- the guard ----------

  const guard: SampleGuard = {
    now: () => clock(),
    subscribe: (listener) => store.subscribe(listener),

    projects: {
      list: () => reply(() => sortedProjects().map(projectView)),
      get: (id) => reply(() => projectView(projectOrThrow(id))),
      spend: (id) =>
        reply((): SpendSummary => {
          const p = projectOrThrow(id);
          return {
            projectId: p.id,
            capCents: p.capCents,
            spendCents: p.spendCents,
            status: spendStatus(p.spendCents, p.capCents),
            percent: percentOfCap(p.spendCents, p.capCents),
            lines: state.spendLines[p.id] ?? [],
          };
        }),
      create: (input) =>
        reply(() => {
          const name = input.name.trim();
          if (!name) throw new GuardError('invalid-input', 'A Project needs a name.');
          if (!Number.isFinite(input.capCents) || input.capCents <= 0) {
            throw new GuardError('invalid-input', 'The monthly cap must be more than $0.');
          }
          const project = newProject(name, input.setting, Math.round(input.capCents), input.folder, 'Project created');
          store.emit(['projects', 'settings']);
          return projectView(project);
        }),
      sampleFolders: () => reply(() => state.sampleFolders),
      scanFolder: (folder) =>
        reply(() => {
          const known = state.folderScans[folder];
          if (known) return known;
          const name = folder.split('\\').filter(Boolean).pop() ?? 'New Project';
          return {
            folder,
            suggestedName: name,
            scenes: [],
            references: [],
            outputs: [],
            proposedLockedSet: null,
            unknownSourceAssets: 0,
          };
        }),
      bringIn: (input) =>
        reply(() => {
          const name = input.name.trim();
          if (!name) throw new GuardError('invalid-input', 'A Project needs a name.');
          const scan = state.folderScans[input.folder];
          const project = newProject(name, input.setting, state.defaultCapCents, input.folder, `Brought in from ${input.folder}`);
          if (scan) {
            const add = (section: 'scenes' | 'references' | 'outputs', fileName: string) => {
              const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
              const type =
                ext === 'max' ? 'max' : ext === 'pdf' ? 'pdf' : ext === 'dwg' ? 'dwg' : ext === 'exr' ? 'exr' : ext === 'mp4' ? 'video' : 'image';
              state.explorer.push({
                id: store.nextId('other', 'ex'),
                projectId: project.id,
                section,
                name: fileName,
                path: `${input.folder}\\${section === 'scenes' ? 'Scenes' : section === 'references' ? 'References' : 'Outputs'}\\${fileName}`,
                type,
                sizeBytes: type === 'max' ? 900 * 1024 * 1024 : 6 * 1024 * 1024,
                modifiedAt: now(),
                media: null,
              });
            };
            scan.scenes.forEach((f) => add('scenes', f));
            scan.references.forEach((f) => add('references', f));
            scan.outputs.forEach((f) => add('outputs', f));
            if (scan.proposedLockedSet) {
              state.lockedSets[project.id].proposals.push({
                id: store.nextId('other', 'lsp'),
                projectId: project.id,
                count: scan.proposedLockedSet.count,
                objectIds: [],
                objectNames: scan.proposedLockedSet.examples,
                reason: `These ${scan.proposedLockedSet.count} objects look like the building.`,
                proposedBy: 'technical',
                proposedAt: now(),
              });
            }
          }
          store.emit(['projects', 'settings', 'explorer', 'locked-set']);
          return projectView(project);
        }),
    },

    max: {
      status: (projectId) =>
        reply(() => {
          projectOrThrow(projectId);
          return state.maxStatus[projectId];
        }),
      openScenes: () => reply(() => state.openScenes.map(({ fileName, path }) => ({ fileName, path }))),
      attach: (projectId, fileName) =>
        reply(() => {
          const project = projectOrThrow(projectId);
          const open = state.openScenes.find((s) => s.fileName === fileName);
          if (!open) throw new GuardError('not-found', `${fileName} is not open in 3ds Max.`);
          project.attachedScene = {
            fileName: open.fileName,
            path: open.path,
            maxVersion: open.maxVersion,
            renderer: open.renderer,
          };
          project.objectCount = open.objectCount;
          state.openScenes = state.openScenes.filter((s) => s.fileName !== fileName);
          state.maxStatus[projectId] = {
            projectId,
            connection: 'connected',
            attachedScene: project.attachedScene,
            selection: { count: 0, names: [] },
            busyText: null,
          };
          for (const item of state.explorer) {
            if (item.projectId === projectId && item.section === 'scenes') {
              item.isAttached = item.name === fileName;
              if (item.isAttached) delete item.note;
            }
          }
          store.emit(['max', 'projects', 'explorer'], projectId);
          return state.maxStatus[projectId];
        }),
    },

    explorer: {
      list: (projectId) =>
        reply(() => {
          projectOrThrow(projectId);
          return state.explorer.filter((e) => e.projectId === projectId);
        }),
    },

    tasks: {
      list: (projectId) =>
        reply(() => {
          projectOrThrow(projectId);
          return state.tasks.filter((t) => t.projectId === projectId);
        }),
    },

    conversation: {
      get: (projectId) => reply(() => conversationFor(projectId)),
      suggestions: (projectId) =>
        reply((): SuggestedRequest[] => {
          projectOrThrow(projectId);
          return scenariosForProject(projectId).map(({ id, label }) => ({ id, projectId, label }));
        }),
      send: (projectId, input) => send(projectId, input),
    },

    changes: {
      list: (projectId) =>
        reply(() => {
          projectOrThrow(projectId);
          return state.changes
            .filter((c) => c.projectId === projectId)
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
            .map(changeView);
        }),
      get: (changeId) => reply(() => changeView(changeOrThrow(changeId))),
      record: (changeId) =>
        reply(() => {
          changeOrThrow(changeId);
          return state.records.find((r) => r.changeId === changeId) ?? null;
        }),
    },

    decisions: { approve, reject, keep, reverse, acceptQuote, declineQuote },

    session: {
      get: (projectId) =>
        reply(() => {
          projectOrThrow(projectId);
          return sessionFor(projectId);
        }),
      revokeStandingApproval: (id) =>
        reply(() => {
          const session = state.sessions.find((s) => s.standingApprovals.some((sa) => sa.id === id));
          if (!session) throw new GuardError('not-found', `There is no Standing Approval ${id}.`);
          const sa = session.standingApprovals.find((s) => s.id === id)!;
          session.standingApprovals = session.standingApprovals.filter((s) => s.id !== id);
          store.appendHistory({
            projectId: session.projectId,
            kind: 'standing-approval',
            summary: `Revoked the Standing Approval for ${changeKindLabels[sa.kind]} on ${sa.group.name}.`,
            person: currentPerson().name,
          });
          store.emit(['session', 'history'], session.projectId);
          return session;
        }),
      end: (projectId) =>
        reply(() => {
          projectOrThrow(projectId);
          const old = sessionFor(projectId);
          const dropped = old.standingApprovals.length;
          const next: Session = {
            id: store.nextId('other', 'session'),
            projectId,
            startedAt: now(),
            recoveryPoint: null,
            standingApprovals: [],
          };
          state.sessions = state.sessions.filter((s) => s.projectId !== projectId);
          state.sessions.push(next);
          store.appendHistory({
            projectId,
            kind: 'session',
            summary: `Ended the session. ${dropped === 1 ? '1 Standing Approval was' : `${dropped} Standing Approvals were`} dropped.`,
            person: currentPerson().name,
          });
          store.emit(['session', 'history'], projectId);
          return next;
        }),
    },

    history: {
      list: (projectId: string, query?: HistoryQuery) =>
        reply(() => {
          projectOrThrow(projectId);
          return store
            .readHistory(projectId)
            .filter((e) => historyMatches(e, query))
            .reverse();
        }),
    },

    rules: {
      list: (projectId) =>
        reply(() => {
          projectOrThrow(projectId);
          return state.rules.filter((r) => r.projectId === projectId);
        }),
      add: (projectId, text) =>
        reply(() => {
          projectOrThrow(projectId);
          const clean = text.trim();
          if (!clean) throw new GuardError('invalid-input', 'A Standing Rule needs some text.');
          const person = currentPerson();
          const rule = {
            id: store.nextId('other', 'rule'),
            projectId,
            text: clean,
            state: 'confirmed' as const,
            proposedBy: null,
            basis: null,
            confirmedBy: person.name,
            at: now(),
          };
          state.rules.push(rule);
          store.appendHistory({ projectId, kind: 'rule', summary: `Added a Standing Rule: ${clean}`, person: person.name });
          store.emit(['rules', 'history'], projectId);
          return rule;
        }),
      confirm: (id) =>
        reply(() => {
          const rule = state.rules.find((r) => r.id === id);
          if (!rule) throw new GuardError('not-found', `There is no Standing Rule ${id}.`);
          if (rule.state !== 'proposed') throw new GuardError('invalid-state', 'This Standing Rule is already confirmed.');
          const person = currentPerson();
          rule.state = 'confirmed';
          rule.confirmedBy = person.name;
          rule.at = now();
          store.appendHistory({
            projectId: rule.projectId,
            kind: 'rule',
            summary: `Confirmed a Standing Rule: ${rule.text}`,
            person: person.name,
            role: rule.proposedBy,
          });
          store.emit(['rules', 'history'], rule.projectId);
          return rule;
        }),
      dismiss: (id) =>
        reply(() => {
          const rule = state.rules.find((r) => r.id === id);
          if (!rule) throw new GuardError('not-found', `There is no Standing Rule ${id}.`);
          if (rule.state !== 'proposed') throw new GuardError('invalid-state', 'Only a proposed Standing Rule can be dismissed.');
          state.rules = state.rules.filter((r) => r.id !== id);
          store.appendHistory({
            projectId: rule.projectId,
            kind: 'rule',
            summary: `Dismissed a proposed Standing Rule: ${rule.text}`,
            person: currentPerson().name,
            role: rule.proposedBy,
          });
          store.emit(['rules', 'history'], rule.projectId);
        }),
      retire: (id) =>
        reply(() => {
          const rule = state.rules.find((r) => r.id === id);
          if (!rule) throw new GuardError('not-found', `There is no Standing Rule ${id}.`);
          if (rule.state !== 'confirmed') throw new GuardError('invalid-state', 'Only a confirmed Standing Rule can be retired.');
          state.rules = state.rules.filter((r) => r.id !== id);
          store.appendHistory({
            projectId: rule.projectId,
            kind: 'rule',
            summary: `Retired a Standing Rule: ${rule.text}`,
            person: currentPerson().name,
          });
          store.emit(['rules', 'history'], rule.projectId);
        }),
    },

    lockedSet: {
      get: (projectId) => reply(() => lockedSetView(projectId)),
      acceptProposal: (id) =>
        reply(() => {
          const { projectId, meta, proposal } = findProposal(id);
          let known = 0;
          for (const objectId of proposal.objectIds) {
            const object = state.scene.find((o) => o.id === objectId && o.projectId === projectId);
            if (object && !object.locked) {
              object.locked = true;
              known += 1;
            }
          }
          meta.unknownLocked += Math.max(0, proposal.count - known);
          meta.unlockedRecently = meta.unlockedRecently.filter((oid) => !proposal.objectIds.includes(oid));
          meta.proposals = meta.proposals.filter((p) => p.id !== id);
          store.appendHistory({
            projectId,
            kind: 'locked-set',
            summary: `Locked ${proposal.count} objects proposed by ${roleLabels[proposal.proposedBy]}: ${proposal.reason}`,
            person: currentPerson().name,
            role: proposal.proposedBy,
          });
          // An open approval sheet refreshes its lock markers and its Standing Approval checkbox.
          store.emit(['locked-set', 'history', 'projects', 'changes', 'conversation'], projectId);
          return lockedSetView(projectId);
        }),
      dismissProposal: (id) =>
        reply(() => {
          const { projectId, meta, proposal } = findProposal(id);
          meta.proposals = meta.proposals.filter((p) => p.id !== id);
          store.appendHistory({
            projectId,
            kind: 'locked-set',
            summary: `Dismissed a proposal to lock ${proposal.count} objects.`,
            person: currentPerson().name,
            role: proposal.proposedBy,
          });
          store.emit(['locked-set', 'history'], projectId);
          return lockedSetView(projectId);
        }),
      unlock: (projectId, objectIds) =>
        reply(() => {
          projectOrThrow(projectId);
          const meta = state.lockedSets[projectId];
          const moved = state.scene.filter((o) => o.projectId === projectId && o.locked && objectIds.includes(o.id));
          for (const object of moved) {
            object.locked = false;
            meta.unlockedRecently = [object.id, ...meta.unlockedRecently.filter((id) => id !== object.id)];
          }
          if (moved.length > 0) {
            store.appendHistory({
              projectId,
              kind: 'locked-set',
              summary: `Unlocked ${moved.map((o) => o.name).join(', ')}. The AI may now ask to move, reshape or remove ${moved.length === 1 ? 'it' : 'them'}.`,
              person: currentPerson().name,
            });
          }
          // An open approval sheet refreshes its lock markers and its Standing Approval checkbox.
          store.emit(['locked-set', 'history', 'projects', 'changes', 'conversation'], projectId);
          return lockedSetView(projectId);
        }),
      lock: (projectId, objectIds) =>
        reply(() => {
          projectOrThrow(projectId);
          const meta = state.lockedSets[projectId];
          const moved = state.scene.filter((o) => o.projectId === projectId && !o.locked && objectIds.includes(o.id));
          for (const object of moved) object.locked = true;
          meta.unlockedRecently = meta.unlockedRecently.filter((id) => !objectIds.includes(id));
          if (moved.length > 0) {
            store.appendHistory({
              projectId,
              kind: 'locked-set',
              summary: `Locked ${moved.map((o) => o.name).join(', ')}.`,
              person: currentPerson().name,
            });
          }
          // An open approval sheet refreshes its lock markers and its Standing Approval checkbox.
          store.emit(['locked-set', 'history', 'projects', 'changes', 'conversation'], projectId);
          return lockedSetView(projectId);
        }),
    },

    shots: {
      list: (projectId) =>
        reply(() => {
          projectOrThrow(projectId);
          return state.shots.filter((s) => s.projectId === projectId);
        }),
      setStatus: (shotId, status) =>
        reply(() => {
          const shot = state.shots.find((s) => s.id === shotId);
          if (!shot) throw new GuardError('not-found', `There is no shot ${shotId}.`);
          shot.status = status;
          store.emit(['shots'], shot.projectId);
          return shot;
        }),
      resolveNote: (shotId, noteId) =>
        reply(() => {
          const shot = state.shots.find((s) => s.id === shotId);
          const note = shot?.notes.find((n) => n.id === noteId);
          if (!shot || !note) throw new GuardError('not-found', `There is no client note ${noteId}.`);
          note.state = 'done';
          store.emit(['shots'], shot.projectId);
          return shot;
        }),
    },

    pictures: {
      list: (projectId) =>
        reply(() => {
          projectOrThrow(projectId);
          return state.pictures.filter((p) => p.projectId === projectId);
        }),
      sendToClient: (pictureId) =>
        reply(() => {
          const picture = state.pictures.find((p) => p.id === pictureId);
          if (!picture) throw new GuardError('not-found', `There is no picture ${pictureId}.`);
          if (picture.label === 'concept') throw new GuardError('concept-not-deliverable', CONCEPT_REASON);
          // Already sent: nothing changes and nothing is written again.
          if (picture.sentToClientAt) return picture;
          picture.sentToClientAt = now();
          store.appendHistory({
            projectId: picture.projectId,
            kind: 'request',
            summary: `Marked "${picture.title}" as sent to the client. Sample data: nothing left the studio.`,
            person: currentPerson().name,
          });
          store.emit(['pictures', 'history'], picture.projectId);
          return picture;
        }),
    },

    render: {
      jobs: (projectId) =>
        reply(() => {
          projectOrThrow(projectId);
          return state.renderJobs.filter((j) => j.projectId === projectId);
        }),
      pool: () => reply(() => state.pool),
      retry: (jobId) =>
        reply(() => {
          const job = state.renderJobs.find((j) => j.id === jobId);
          if (!job) throw new GuardError('not-found', `There is no render job ${jobId}.`);
          if (job.state !== 'failed' && job.state !== 'cancelled') {
            throw new GuardError('invalid-state', 'Only a failed or cancelled job can be retried.');
          }
          job.state = 'queued';
          job.attempts += 1;
          job.failure = null;
          job.progress = 0;
          job.workstationId = null;
          job.etaMinutes = null;
          job.submittedAt = now();
          store.emit(['render'], job.projectId);
          return job;
        }),
      cancel: (jobId) =>
        reply(() => {
          const job = state.renderJobs.find((j) => j.id === jobId);
          if (!job) throw new GuardError('not-found', `There is no render job ${jobId}.`);
          if (job.state !== 'queued' && job.state !== 'rendering') {
            throw new GuardError('invalid-state', 'Only a queued or rendering job can be cancelled.');
          }
          const ws = state.pool.find((w) => w.currentJobId === job.id);
          if (ws) {
            ws.state = 'free';
            ws.currentJobId = null;
            ws.memoryUsedGb = null;
          }
          job.state = 'cancelled';
          job.etaMinutes = null;
          store.emit(['render'], job.projectId);
          return job;
        }),
    },

    library: {
      search: (query) =>
        reply(() => {
          const text = query.text?.trim().toLowerCase();
          return state.library.filter((item) => {
            if (query.kind && item.kind !== query.kind) return false;
            if (query.sourceUnknownOnly && item.licenceNote !== null) return false;
            if (query.sourceClass) {
              const cls = state.connectors.find((c) => c.id === item.sourceId)?.sourceClass ?? null;
              if (cls !== query.sourceClass) return false;
            }
            if (text) {
              const haystack = [item.name, item.category, ...item.tags, item.licenceNote?.source ?? ''].join(' ').toLowerCase();
              if (!haystack.includes(text)) return false;
            }
            return true;
          });
        }),
      samplePictures: () => reply(() => state.samplePictures),
      searchByPicture: (samplePictureId) =>
        reply(() => {
          const matches = state.pictureMatches[samplePictureId];
          if (!matches) throw new GuardError('not-found', `There is no sample picture ${samplePictureId}.`);
          return matches
            .map((m) => ({ item: state.library.find((i) => i.id === m.itemId), similarity: m.similarity }))
            .filter((m): m is { item: LibraryItem; similarity: number } => Boolean(m.item))
            .sort((a, b) => b.similarity - a.similarity);
        }),
      sources: () =>
        reply(() =>
          state.connectors
            .filter((c) => c.sourceClass !== null)
            .map((c) => ({
              id: c.id,
              name: c.name,
              sourceClass: c.sourceClass!,
              state: c.state === 'not-connected' ? ('signed-out' as const) : c.state,
              stateText: c.stateText,
              itemCount: state.library.filter((i) => i.sourceId === c.id).length,
            })),
        ),
      holding: () => reply(() => state.holding),
      fileIntoLibrary: (holdingId) =>
        reply(() => {
          const item = state.holding.find((h) => h.id === holdingId);
          if (!item) throw new GuardError('not-found', `There is no Holding Folder item ${holdingId}.`);
          const passed = item.checks.every((ch) => ch.state === 'passed' || ch.state === 'not-needed');
          if (!passed) throw new GuardError('holding-checks-not-passed', 'Every check must pass first.');
          const result = HOLDING_RESULTS[item.id] ?? {
            name: item.fileName,
            category: item.kind === 'material' ? 'Material' : 'Asset',
            swatch: null,
            tags: [],
            detail: item.fileName,
            licence: 'See the Source',
          };
          const cls = state.connectors.find((c) => c.id === item.sourceId)?.sourceClass;
          const libraryItem: LibraryItem = {
            id: store.nextId('other', 'lib'),
            kind: item.kind,
            name: result.name,
            category: result.category,
            tags: result.tags,
            media: null,
            swatch: result.swatch,
            licenceNote: {
              source: item.sourceName,
              licence: result.licence,
              account: cls === 'open' ? null : 'Studio account',
              date: now(),
            },
            sourceId: item.sourceId,
            addedAt: now(),
            usedIn: [],
            generated: false,
            detail: result.detail,
          };
          state.library.push(libraryItem);
          state.holding = state.holding.filter((h) => h.id !== holdingId);
          store.emit(['library']);
          return libraryItem;
        }),
      discard: (holdingId) =>
        reply(() => {
          if (!state.holding.some((h) => h.id === holdingId)) {
            throw new GuardError('not-found', `There is no Holding Folder item ${holdingId}.`);
          }
          state.holding = state.holding.filter((h) => h.id !== holdingId);
          store.emit(['library']);
        }),
    },

    hub: {
      maxPlugins: () => reply(() => state.maxPlugins),
      extensions: () => reply(() => state.extensions),
      setExtensionEnabled: (id, enabled) =>
        reply(() => {
          const extension = state.extensions.find((e) => e.id === id);
          if (!extension) throw new GuardError('not-found', `There is no Extension ${id}.`);
          extension.enabled = enabled;
          store.emit(['hub']);
          return extension;
        }),
      connectors: () => reply(() => state.connectors),
      signIn: (id) =>
        reply(() => {
          const connector = state.connectors.find((c) => c.id === id);
          if (!connector) throw new GuardError('not-found', `There is no Connector ${id}.`);
          if (!connector.canSignIn) throw new GuardError('sign-in-unavailable', `${connector.name} has no sign-in.`);
          connector.state = 'signed-in';
          connector.stateText = 'Signed in';
          store.emit(['hub', 'library']);
          return connector;
        }),
      signOut: (id) =>
        reply(() => {
          const connector = state.connectors.find((c) => c.id === id);
          if (!connector) throw new GuardError('not-found', `There is no Connector ${id}.`);
          if (!connector.canSignIn) throw new GuardError('sign-in-unavailable', `${connector.name} has no sign-in.`);
          connector.state = 'signed-out';
          connector.stateText = 'Not signed in';
          store.emit(['hub', 'library']);
          return connector;
        }),
    },

    settings: {
      get: () => reply(settingsView),
      setTheme: (theme) =>
        reply(() => {
          state.theme = theme;
          store.emit(['settings']);
          return settingsView();
        }),
      setDefaultSetting: (setting) =>
        reply(() => {
          state.defaultSetting = setting;
          store.emit(['settings']);
          return settingsView();
        }),
      setDefaultCap: (cents) =>
        reply(() => {
          if (!Number.isFinite(cents) || cents <= 0) throw new GuardError('invalid-input', 'The cap must be more than $0.');
          state.defaultCapCents = Math.round(cents);
          store.emit(['settings']);
          return settingsView();
        }),
      setProjectCap: (projectId, cents) =>
        reply(() => {
          const project = projectOrThrow(projectId);
          if (!Number.isFinite(cents) || cents <= 0) throw new GuardError('invalid-input', 'The cap must be more than $0.');
          project.capCents = Math.round(cents);
          store.emit(['settings', 'projects'], projectId);
          return settingsView();
        }),
      setRoleModel: (role, model) =>
        reply(() => {
          const setting = state.roles.find((r) => r.role === role);
          if (!setting) throw new GuardError('not-found', `There is no Role ${role}.`);
          setting.model = model;
          store.emit(['settings']);
          return settingsView();
        }),
    },

    tools: {
      submit: async (request) => {
        await wait(latencyMs);
        return clone(submitCore(request));
      },
      checkDecision: (changeId) =>
        reply(() => {
          const change = changeOrThrow(changeId);
          return { changeId: change.id, state: change.state };
        }),
    },
  };

  return guard;
}
