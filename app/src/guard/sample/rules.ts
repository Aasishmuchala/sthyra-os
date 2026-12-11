// Pure rule functions of the sample Guard. No state lives here.

import type {
  ActionRequest,
  Change,
  ChangeItem,
  ChangeKind,
  Extension,
  ExtensionCommand,
  HistoryEntry,
  HistoryQuery,
  Level,
  PlanStep,
  Quote,
  RequestKind,
} from '../types';
import { formatUsd } from '../money';
import { roleLabels } from '../labels';

/**
 * The fixed table of Typed Actions: level, the kind of Change it makes, whether it is a paid step and whether it
 * always sends a picture out (whatever the request says).
 */
export const TYPED_ACTIONS: Record<string, { level: Level; kind?: ChangeKind; paid?: boolean; sendsPicture?: boolean }> = {
  'scene.summary': { level: 'look' },
  'objects.list': { level: 'look' },
  'selection.read': { level: 'look' },
  'object.details': { level: 'look' },
  'material.details': { level: 'look' },
  'cameras.list': { level: 'look' },
  'lights.list': { level: 'look' },
  'render-settings.read': { level: 'look' },
  'scene.dependencies': { level: 'look' },
  'viewport.grab': { level: 'look' },
  'region.render': { level: 'look' },
  'files.list': { level: 'look' },
  'spend.summary': { level: 'look' },
  'material.create': { level: 'add' },
  'light.create': { level: 'add' },
  'camera.create': { level: 'add' },
  'object.create': { level: 'add' },
  'asset.merge': { level: 'add' },
  'layer.create': { level: 'add' },
  'scene.save-as-version': { level: 'add' },
  'picture.generate': { level: 'add', paid: true, sendsPicture: true },
  'material.assign': { level: 'change', kind: 'assign-material' },
  'property.set': { level: 'change', kind: 'set-property' },
  'object.transform': { level: 'change', kind: 'transform' },
  'object.reshape': { level: 'change', kind: 'reshape' },
  'object.set-aside': { level: 'change', kind: 'set-aside' },
  'render-settings.change': { level: 'change', kind: 'render-settings' },
  'paths.relink': { level: 'change', kind: 'relink-paths' },
  'free-script.propose': { level: 'change', kind: 'free-script' },
};

/**
 * What writing a property alters, by the property written, whatever action writes it. Any other property the scene
 * table knows is a plain value.
 */
export const PROPERTY_KINDS: Record<string, ChangeKind> = {
  Position: 'transform',
  Rotation: 'transform',
  Scale: 'transform',
  Pivot: 'transform',
  Shape: 'reshape',
  Vertices: 'reshape',
  Layer: 'set-aside',
  Material: 'assign-material',
};

/** How strict each kind of Change is: the kind of a Change is the strictest of its action's and its property's. */
const KIND_STRICTNESS: Record<ChangeKind, number> = {
  'set-property': 0,
  'render-settings': 0,
  'relink-paths': 1,
  'assign-material': 2,
  transform: 3,
  reshape: 4,
  'set-aside': 5,
  'free-script': 6,
};

export function strictestKind(a: ChangeKind, b: ChangeKind): ChangeKind {
  return KIND_STRICTNESS[b] > KIND_STRICTNESS[a] ? b : a;
}

/** A property name as the Guard's own table spells it ("position" is Position), else the name trimmed. */
export function canonicalProperty(property: string): string {
  if (typeof property !== 'string') return '';
  const clean = property.trim();
  const lower = clean.toLowerCase();
  return Object.keys(PROPERTY_KINDS).find((k) => k.toLowerCase() === lower) ?? clean;
}

/** Kinds whose written property comes from the request's `values.property`. */
export function writesNamedProperty(kind: ChangeKind | null): boolean {
  return kind === 'set-property' || kind === 'render-settings';
}

/** The Connectors a picture or film can be made through: the ones the Pictures and Film screens offer. */
export const PICTURE_CONNECTORS: readonly string[] = ['higgsfield', 'runway'];

/** A plain object: made with `{}` or with no prototype, not a list, a date or a class. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** Every own entry of a plain object is a plain data value that passes `test`, and every key is text. */
function ownEntriesAre(value: Record<string, unknown>, test: (v: unknown) => boolean): boolean {
  return Reflect.ownKeys(value).every((key) => {
    if (typeof key !== 'string') return false;
    const d = Object.getOwnPropertyDescriptor(value, key);
    return d !== undefined && 'value' in d && test(d.value);
  });
}

/** A field of a plain object, read as data only: a getter is never run. Undefined when it is not there. */
function field(value: Record<string, unknown>, key: string): { present: boolean; value: unknown } {
  const d = Object.getOwnPropertyDescriptor(value, key);
  if (!d) return { present: false, value: undefined };
  if (!('value' in d)) return { present: true, value: d.get };
  return { present: d.value !== undefined, value: d.value };
}

const isText = (v: unknown): v is string => typeof v === 'string';

/**
 * The shape of a request, checked before anything else reads it: `projectId`, `role`, `requestKind` and `action` are
 * text; `declaredLevel` and `groupName` are absent or text; `objectIds` is absent or a list of text; `values` is absent
 * or a plain object whose own entries are all text; `paid` is absent or `{ connectorId: text, amountCents: number,
 * label: text }`; `sendsPicture` is absent or `{ connectorId: text }`. Null when the request has that shape, else the
 * plain reason it does not.
 */
export function requestShapeProblem(request: unknown): string | null {
  if (!isPlainObject(request)) return 'The Guard could not read this request: it is not a request.';
  const words: Record<string, string> = {
    projectId: 'Project',
    role: 'Role',
    requestKind: 'kind of request',
    action: 'action',
    declaredLevel: 'level',
    groupName: 'group name',
    objectIds: 'list of objects',
    values: 'values',
  };
  const problem = (name: string, should: string) =>
    `The Guard could not read this request: its ${words[name] ?? name} ${should}. Nothing was made.`;
  for (const name of ['projectId', 'role', 'requestKind', 'action']) {
    const f = field(request, name);
    if (!f.present || !isText(f.value)) return problem(name, 'must be text');
  }
  for (const name of ['declaredLevel', 'groupName']) {
    const f = field(request, name);
    if (f.present && !isText(f.value)) return problem(name, 'must be text when it is given');
  }
  const objectIds = field(request, 'objectIds');
  if (objectIds.present) {
    const list = objectIds.value;
    if (!Array.isArray(list) || Object.getPrototypeOf(list) !== Array.prototype) return problem('objectIds', 'must be a list of objects');
    for (let i = 0; i < list.length; i += 1) {
      const d = Object.getOwnPropertyDescriptor(list, i);
      if (!d || !('value' in d) || !isText(d.value)) return problem('objectIds', 'must name each object as text');
    }
  }
  const values = field(request, 'values');
  if (values.present && (!isPlainObject(values.value) || !ownEntriesAre(values.value, isText))) {
    return problem('values', 'must be named values, each as text');
  }
  const paid = field(request, 'paid');
  if (paid.present) {
    const p = paid.value;
    if (!isPlainObject(p)) return problem('paid step', 'must give a Connector, an amount and a label');
    const connectorId = field(p, 'connectorId');
    const amount = field(p, 'amountCents');
    const label = field(p, 'label');
    if (!isText(connectorId.value) || !isText(label.value) || (amount.present && typeof amount.value !== 'number')) {
      return problem('paid step', 'must give a Connector and a label as text, and an amount as a number');
    }
  }
  const sends = field(request, 'sendsPicture');
  if (sends.present && (!isPlainObject(sends.value) || !isText(field(sends.value, 'connectorId').value))) {
    return problem('picture to send', 'must name its Connector as text');
  }
  return null;
}

/**
 * A fresh copy of a request that has passed `requestShapeProblem`, with only the fields the Guard reads. The AI side
 * does not say who asked or what the approval card says, so `requestedBy` and `values.title` are left out.
 */
export function aiSideCopy(request: ActionRequest): ActionRequest {
  const copy: ActionRequest = {
    projectId: request.projectId,
    role: request.role,
    requestKind: request.requestKind,
    action: request.action,
  };
  if (request.declaredLevel !== undefined) copy.declaredLevel = request.declaredLevel;
  if (request.groupName !== undefined) copy.groupName = request.groupName;
  if (request.objectIds !== undefined) copy.objectIds = [...request.objectIds];
  if (request.values !== undefined) {
    const values: Record<string, string> = {};
    for (const key of Object.keys(request.values)) if (key !== 'title') values[key] = request.values[key];
    copy.values = values;
  }
  if (request.paid !== undefined) {
    copy.paid = { connectorId: request.paid.connectorId, amountCents: request.paid.amountCents, label: request.paid.label };
  }
  if (request.sendsPicture !== undefined) copy.sendsPicture = { connectorId: request.sendsPicture.connectorId };
  return copy;
}

/** The ten Roles, by the Guard's own list. Own properties only, so "__proto__" or "constructor" is no Role. */
export function isKnownRole(role: unknown): role is keyof typeof roleLabels {
  return typeof role === 'string' && Object.prototype.hasOwnProperty.call(roleLabels, role);
}

export function unknownRoleReason(role: unknown): string {
  return typeof role === 'string' && role.trim()
    ? `${role} is not one of the ten Roles. The Guard answers only the Roles on its own list.`
    : 'This request names no Role. The Guard answers only the Roles on its own list.';
}

export function notPictureConnectorReason(connectorName: string): string {
  return `${connectorName} does not make pictures or film. A picture is made only through Higgsfield or Runway.`;
}

export function unpricedCommandReason(action: string): string {
  return `${action} has no price in the Hub, so no Quote was made and nothing was spent.`;
}

export const RENDER_SETTINGS_OBJECTS_REASON =
  'Render settings belong to the scene, not to objects, so a change to them cannot name objects.';

export function notRenderSettingReason(property: string): string {
  return `${property} is a property of scene objects, not a render setting.`;
}

const SCENELESS_ACTIONS = new Set(['files.list', 'spend.summary', 'picture.generate']);

/** Every action needs an Attached Scene except listing files, the spend summary and generating a picture. */
export function needsScene(request: ActionRequest): boolean {
  if (request.requestKind === 'typed-action') return !SCENELESS_ACTIONS.has(request.action);
  return true;
}

/** What the Guard's own tables say a request is. Nothing here is taken from what the request says about itself. */
export interface Classification {
  level: Level;
  /** The kind of Change, for a Change-level request. `property.set` is narrowed by `propertyKind`. */
  kind: ChangeKind | null;
  paid: boolean;
  /** The Connector the Guard's tables fix for this step, if any. */
  connectorId: string | null;
  /** The price the Guard's tables give the step. An Extension Command is always quoted at it. */
  priceCents: number | null;
  /** The step always sends a picture out through its Connector, so the NDA rule applies whatever the request says. */
  sendsPicture: boolean;
  extension: Extension | null;
  command: ExtensionCommand | null;
}

export type ClassifyResult =
  | { ok: true; classification: Classification }
  | { ok: false; code: 'unknown-action' | 'unknown-command' | 'extension-off'; reason: string };

/**
 * Classifies a request from the fixed Typed Action table and the Hub's Extension data.
 * A Free Script is always a Change, whatever it declares. An Extension Command takes the level, the kind,
 * whether it is paid and its Connector from its entry in the Hub, and only if its Extension is switched on.
 */
export function classify(request: ActionRequest, extensions: Extension[]): ClassifyResult {
  const none = { paid: false, connectorId: null, priceCents: null, sendsPicture: false, extension: null, command: null };
  if (request.requestKind !== 'typed-action' && request.requestKind !== 'extension-command' && request.requestKind !== 'free-script') {
    return { ok: false, code: 'unknown-action', reason: unknownRequestKindReason(request.requestKind) };
  }
  if (request.requestKind === 'free-script') {
    return { ok: true, classification: { ...none, level: 'change', kind: 'free-script' } };
  }
  if (typeof request.action !== 'string') {
    return { ok: false, code: 'unknown-action', reason: 'This request names no action as text. The Guard runs only the actions on its fixed list.' };
  }
  if (request.requestKind === 'extension-command') {
    const dot = request.action.indexOf('.');
    const extension = dot > 0 ? extensions.find((e) => e.id === request.action.slice(0, dot)) : undefined;
    const command = extension?.commands.find((c) => c.id === request.action.slice(dot + 1));
    if (!extension || !command || (command.level === 'change' && !command.changeKind)) {
      return { ok: false, code: 'unknown-command', reason: unknownCommandReason(request.action) };
    }
    if (!extension.enabled) return { ok: false, code: 'extension-off', reason: extensionOffReason(extension.name) };
    return {
      ok: true,
      classification: {
        level: command.level,
        kind: command.level === 'change' ? (command.changeKind ?? null) : null,
        paid: command.paid,
        connectorId: command.connectorId ?? null,
        priceCents: command.priceCents ?? null,
        sendsPicture: false,
        extension,
        command,
      },
    };
  }
  const entry = Object.prototype.hasOwnProperty.call(TYPED_ACTIONS, request.action) ? TYPED_ACTIONS[request.action] : undefined;
  if (!entry) return { ok: false, code: 'unknown-action', reason: unknownActionReason(request.action) };
  return {
    ok: true,
    classification: { ...none, level: entry.level, kind: entry.kind ?? null, paid: entry.paid ?? false, sendsPicture: entry.sendsPicture ?? false },
  };
}

/**
 * The kind of Change `property.set` makes, from the property it writes. A property outside the fixed table
 * must be one the scene table knows on every target; otherwise null (refused as unknown-property).
 */
export function propertyKind(property: string | undefined, objects: { props: Record<string, string> }[]): ChangeKind | null {
  if (typeof property !== 'string' || !property) return null;
  if (Object.prototype.hasOwnProperty.call(PROPERTY_KINDS, property)) return PROPERTY_KINDS[property];
  if (objects.length === 0) return null;
  return objects.every((o) => Object.prototype.hasOwnProperty.call(o.props, property)) ? 'set-property' : null;
}

/** A Quote amount is a positive whole number of cents. */
export function isValidAmount(amountCents: unknown): amountCents is number {
  return typeof amountCents === 'number' && Number.isSafeInteger(amountCents) && amountCents > 0;
}

/** Kinds that alter an object's shape, position or existence: refused on the Locked Set. */
export function touchesShape(kind: ChangeKind): boolean {
  return kind === 'transform' || kind === 'reshape' || kind === 'set-aside';
}

/** The targets a Change of this kind may not touch because they are in the Locked Set now. */
export function lockedSetBlock<T extends { name: string; locked: boolean }>(kind: ChangeKind, objects: T[]): string[] {
  if (!touchesShape(kind)) return [];
  return objects.filter((o) => o.locked).map((o) => o.name);
}

/** A write of this property alters what a locked object's fingerprint covers, or sets the object aside. */
export function writesLockedProperty(property: unknown): boolean {
  // Anything that is not plain text cannot be shown harmless, so it counts as touching what is locked.
  if (typeof property !== 'string') return true;
  const canonical = canonicalProperty(property);
  return (FINGERPRINT_PROPS as readonly string[]).includes(canonical) || canonical === 'Layer';
}

/**
 * The backstop, where a write is prepared and again where it is applied: the targets that are locked now and that
 * the write would move, reshape or set aside, by its kind or by the property each item actually writes.
 */
export function lockedWriteBlock(kind: ChangeKind, items: { name: string; locked: boolean; property: string }[]): string[] {
  const names = items.filter((i) => i.locked && (touchesShape(kind) || writesLockedProperty(i.property))).map((i) => i.name);
  return [...new Set(names)];
}

/** What a Standing Approval is matched on. */
export interface StandingScope {
  kind: ChangeKind;
  requestKind: RequestKind;
  action: string;
  property: string | null;
  objectIds: string[];
}

/** The property a Change writes, as a Standing Approval records it. */
export function scopeProperty(items: Pick<ChangeItem, 'property'>[]): string | null {
  return items[0]?.property ?? null;
}

/**
 * A later Change rides on a Standing Approval only when its kind, request kind, action and property are all the
 * same and every target is in the approved group. Eligibility on live state is checked separately.
 */
export function standingApprovalCovers(approval: StandingScope, change: StandingScope): boolean {
  return (
    approval.kind === change.kind &&
    approval.requestKind === change.requestKind &&
    approval.action === change.action &&
    approval.property === change.property &&
    change.objectIds.length > 0 &&
    change.objectIds.every((id) => approval.objectIds.includes(id))
  );
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** The History line for a Change put back before its write. */
export function putBackText(changeId: string, reason: string): string {
  return `${changeId} was not applied: ${reason.trim().replace(/\.+$/, '')}. It waits for a decision again.`;
}

export function projectArchivedReason(projectName: string): string {
  return `${projectName} is archived. Bring it back before asking for work in it.`;
}

export function lockedSetReason(objectNames: string[]): string {
  const verb = objectNames.length > 1 ? 'are' : 'is';
  return `${joinNames(objectNames)} ${verb} in the Locked Set. A locked object cannot be reshaped, moved or removed until a person unlocks it in Rules.`;
}

export function ndaReason(projectName: string, connectorName: string): string {
  return `${projectName} is an NDA Project. No picture, drawing or file leaves the studio, so ${connectorName} cannot be used.`;
}

export function capReason(amountCents: number, projectName: string, spendCents: number, capCents: number): string {
  return `This step costs ${formatUsd(amountCents)}. ${projectName} has spent ${formatUsd(spendCents)} of its ${formatUsd(capCents)} monthly cap, so it would pass the cap.`;
}

export function unknownActionReason(action: string): string {
  return `${action} is not a Typed Action. The Guard runs only the actions on its fixed list.`;
}

export function unknownRequestKindReason(requestKind: unknown): string {
  return `${String(requestKind)} is not a kind of request the Guard knows. It answers Typed Actions, Extension Commands and Free Scripts only.`;
}

export function unknownCommandReason(action: string): string {
  return `${action} is not an Extension Command in the Hub. The Guard runs only the commands an Extension declares.`;
}

export function extensionOffReason(extensionName: string): string {
  return `${extensionName} is switched off in the Hub.`;
}

export function unknownObjectReason(objectIds: string[], sceneFileName: string): string {
  const verb = objectIds.length > 1 ? 'are' : 'is';
  return `${joinNames(objectIds)} ${verb} not in the scene table of ${sceneFileName}. The Guard acts only on objects it knows.`;
}

export function unknownPropertyReason(property: string | undefined, objectNames: string[]): string {
  const target = objectNames.length > 0 ? ` on ${joinNames(objectNames)}` : '';
  return property
    ? `${property} is not a property the Guard knows${target}.`
    : `This request names no property to change${target}.`;
}

export const INVALID_AMOUNT_REASON =
  'The amount for this step is not a whole number of cents above zero, so no Quote was made and nothing was spent.';

export function unknownConnectorReason(connectorId: string | null): string {
  return connectorId
    ? `${connectorId} is not a Connector in the Hub. The Guard sends nothing through a Connector it does not know.`
    : 'This step names no Connector from the Hub. The Guard sends nothing through a Connector it does not know.';
}

/** A Connector can carry a step only while it is ready or signed in. */
export function connectorUsable(connector: { state: string }): boolean {
  return connector.state === 'ready' || connector.state === 'signed-in';
}

export function connectorUnavailableReason(connector: { name: string; state: string }): string {
  const why =
    connector.state === 'signed-out'
      ? 'is not signed in'
      : connector.state === 'not-connected'
        ? 'is not connected yet'
        : connector.state === 'waiting-written-answer'
          ? 'is waiting for a written answer and can only be used by hand'
          : 'cannot be used right now';
  return `${connector.name} ${why}. The Guard sends nothing through it until a person sets it up in the Hub.`;
}

export function noSceneReason(projectName: string): string {
  return `${projectName} has no Attached Scene. Attach an open 3ds Max scene in the Max panel first.`;
}

export function exceedsCap(spendCents: number, amountCents: number, capCents: number): boolean {
  return spendCents + amountCents > capCents;
}

/** A Quote warns when the spend after it reaches 80% of the cap. */
export function quoteWarning(spendCents: number, amountCents: number, capCents: number): boolean {
  return (spendCents + amountCents) * 100 >= capCents * 80;
}

export const FREE_SCRIPT_NOT_REVERSIBLE =
  'A Free Script has no Change Record. Restore the Recovery Point taken before it instead.';

/** Whether a Standing Approval may be given for this Change, and why not. */
export function standingApprovalEligibility(
  kind: ChangeKind,
  items: Pick<ChangeItem, 'locked'>[],
): { eligible: boolean; reason: string | null } {
  if (kind === 'free-script') return { eligible: false, reason: 'A Free Script is approved one at a time.' };
  if (kind === 'set-aside') return { eligible: false, reason: 'Removing objects is approved one at a time.' };
  const locked = items.filter((i) => i.locked).length;
  if (locked > 0) return { eligible: false, reason: `${locked} of these objects are in the Locked Set.` };
  return { eligible: true, reason: null };
}

/** The scene property a kind of Change writes. */
export function propertyFor(kind: ChangeKind, values: Record<string, string> | undefined): string {
  const named = typeof values?.property === 'string' ? values.property : undefined;
  switch (kind) {
    case 'assign-material':
      return 'Material';
    case 'transform':
      return 'Position';
    case 'reshape':
      return 'Shape';
    case 'set-aside':
      return 'Layer';
    case 'relink-paths':
      return 'Path';
    case 'render-settings':
      return named ?? 'Render setting';
    case 'free-script':
      return 'Unknown until it runs';
    default:
      return named ?? 'Value';
  }
}

export const SET_ASIDE_LAYER = 'Sthyra_Set_Aside';

function countWord(n: number): string {
  return n === 1 ? '1 object' : `${n} objects`;
}

/** A plain title for a new Change. */
export function changeTitle(kind: ChangeKind, objectNames: string[], values: Record<string, string> | undefined): string {
  if (values?.title) return values.title;
  const n = objectNames.length;
  const target = n === 1 ? objectNames[0] : countWord(n);
  switch (kind) {
    case 'assign-material':
      return `Assign ${values?.material ?? 'a material'} to ${countWord(n)}`;
    case 'set-property':
      return `Change ${values?.property ?? 'a value'} on ${target}`;
    case 'transform':
      return `Move ${target}`;
    case 'reshape':
      return `Reshape ${target}`;
    case 'set-aside':
      return `Set ${target} aside`;
    case 'relink-paths':
      return `Relink file paths on ${target}`;
    case 'render-settings':
      return 'Change the render settings';
    case 'free-script':
      return values?.description ?? 'Run a Free Script';
  }
}

/** The Project card's line for a Change in its current state. */
export function changeActivityText(change: Pick<Change, 'title' | 'state'>): string {
  switch (change.state) {
    case 'awaiting-approval':
      return `${change.title} is waiting for a decision`;
    case 'applying':
      return `${change.title} is being applied`;
    case 'awaiting-verdict':
      return `${change.title} is applied, waiting for Keep or Reverse`;
    case 'kept':
      return `${change.title} was kept`;
    case 'reversed':
      return `${change.title} was reversed`;
    case 'rejected':
      return `${change.title} was rejected`;
  }
}

/** A linked plan step follows its Quote or Change. */
export function planStepStatus(step: PlanStep, quote: Quote | undefined, change: Change | undefined): PlanStep['status'] {
  if (step.quoteId && quote) {
    if (quote.state === 'ran') return 'done';
    if (quote.state === 'declined') return 'stopped';
    return 'waiting';
  }
  if (step.changeId && change) {
    switch (change.state) {
      case 'awaiting-approval':
        return 'waiting';
      case 'applying':
        return 'running';
      case 'awaiting-verdict':
      case 'kept':
        return 'done';
      case 'rejected':
        return 'stopped';
      case 'reversed':
        return 'reversed';
    }
  }
  return step.status;
}

/** History search: text matches the summary, the person, the Role label and the Change id, case-insensitive. */
export function historyMatches(entry: HistoryEntry, query: HistoryQuery | undefined): boolean {
  if (!query) return true;
  if (query.kinds && query.kinds.length > 0 && !query.kinds.includes(entry.kind)) return false;
  if (query.role && entry.role !== query.role) return false;
  if (query.person && entry.person !== query.person) return false;
  const text = query.text?.trim().toLowerCase();
  if (text) {
    const haystack = [entry.summary, entry.person ?? '', entry.role ? roleLabels[entry.role] : '', entry.changeId ?? '']
      .join(' ')
      .toLowerCase();
    if (!haystack.includes(text)) return false;
  }
  return true;
}

/** "chg-0147" → "0147". */
export function idNumber(id: string): string {
  return id.slice(id.lastIndexOf('-') + 1);
}

export function padId(prefix: string, n: number): string {
  return `${prefix}-${String(n).padStart(4, '0')}`;
}

/** What a locked object's fingerprint covers: its shape and position, never its material. */
export const FINGERPRINT_PROPS = ['Position', 'Rotation', 'Scale', 'Shape', 'Pivot', 'Vertices'] as const;

export function fingerprintOf(object: { props: Record<string, string> }): string {
  return FINGERPRINT_PROPS.map((p) => `${p}=${object.props[p] ?? ''}`).join('|');
}

/** The first fingerprint property that differs, or null when the object matches its fingerprint. */
export function fingerprintDifference(object: { props: Record<string, string>; fingerprint: string | null }): string | null {
  if (object.fingerprint === null) return null;
  const recorded = Object.fromEntries(object.fingerprint.split('|').map((part) => part.split('=') as [string, string]));
  for (const p of FINGERPRINT_PROPS) {
    if ((recorded[p] ?? '') !== (object.props[p] ?? '')) return p;
  }
  return null;
}
