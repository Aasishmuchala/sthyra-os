// The rules of tools.submit, and Quotes for the areas. What a request is comes from the Guard's own tables
// (the Typed Action table, the Hub's Extension data, the scene table and the Connectors), never from what the
// request says about itself. The request entry is written before any check that can fail.

import type {
  ActionRequest,
  Change,
  ChangeItem,
  ChangeKind,
  Connector,
  FreeScriptText,
  Level,
  Project,
  Quote,
  Refusal,
  RefusalCode,
  RequestOutcome,
  StandingApproval,
} from '../../types';
import { changeKindLabels, roleLabels } from '../../labels';
import { formatUsd } from '../../money';
import { formatBytes } from '../../../lib/format';
import {
  FREE_SCRIPT_NOT_REVERSIBLE,
  INVALID_AMOUNT_REASON,
  PICTURE_CONNECTORS,
  PROPERTY_KINDS,
  RENDER_SETTINGS_OBJECTS_REASON,
  SET_ASIDE_LAYER,
  canonicalProperty,
  capReason,
  changeActivityText,
  changeTitle,
  classify,
  connectorUnavailableReason,
  connectorUsable,
  exceedsCap,
  isKnownRole,
  isValidAmount,
  lockedSetReason,
  lockedWriteBlock,
  ndaReason,
  needsScene,
  noSceneReason,
  notPictureConnectorReason,
  notRenderSettingReason,
  projectArchivedReason,
  putBackText,
  requestShapeProblem,
  propertyFor,
  propertyKind,
  quoteWarning,
  scopeProperty,
  standingApprovalCovers,
  standingApprovalEligibility,
  strictestKind,
  unknownConnectorReason,
  unknownObjectReason,
  unknownPropertyReason,
  unknownRoleReason,
  unpricedCommandReason,
  writesNamedProperty,
  type Classification,
  type StandingScope,
} from '../rules';
import { GuardError } from '../../types';
import type { SceneObject } from '../store';
import type { Core, QuoteResult } from '../kernel';
import { applyChange, regionMedia } from './apply';

export const ACTION_TEXT: Record<string, string> = {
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

export { projectArchivedReason };

/** The plain words for a Typed Action, by the Guard's own table only. */
function actionText(action: string): string {
  return Object.prototype.hasOwnProperty.call(ACTION_TEXT, action) ? ACTION_TEXT[action] : action;
}

export function scopeOfChange(change: Change): StandingScope {
  return {
    kind: change.kind,
    requestKind: change.requestKind,
    action: change.action,
    property: scopeProperty(change.items),
    objectIds: change.group.objectIds,
  };
}

export function scopeOfApproval(approval: StandingApproval): StandingScope {
  return {
    kind: approval.kind,
    requestKind: approval.requestKind,
    action: approval.action,
    property: approval.property,
    objectIds: approval.group.objectIds,
  };
}

function isPropertySet(request: ActionRequest): boolean {
  return request.requestKind === 'typed-action' && request.action === 'property.set';
}

/**
 * The property a request writes when it names one: `property.set`, and any action whose kind writes the property
 * in `values.property` (a plain value, a render setting). Null when the property written is fixed by the kind.
 */
function namedProperty(request: ActionRequest, actionKind: ChangeKind | null): string | null {
  if (!isPropertySet(request) && !writesNamedProperty(actionKind)) return null;
  const property = request.values?.property;
  return typeof property === 'string' && property.trim() ? canonicalProperty(property) : null;
}

/** A plain title for a request's Change. A request that names its property is titled by that property. */
function titleFor(request: ActionRequest, kind: ChangeKind, objectNames: string[], property: string | null): string {
  if (property === null) return changeTitle(kind, objectNames, request.values);
  if (kind === 'assign-material') {
    return changeTitle(kind, objectNames, { ...request.values, material: request.values?.value ?? 'a material' });
  }
  return changeTitle('set-property', objectNames, { ...request.values, property });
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

/** The script a Free Script request carries. The Guard counts its lines; the request's own count is never used. */
function scriptOf(request: ActionRequest, kind: ChangeKind): FreeScriptText | null {
  if (kind !== 'free-script' || !request.values?.script) return null;
  const code = request.values.script;
  return {
    language: request.values.language === 'python' ? 'python' : 'maxscript',
    code,
    lineCount: code.split('\n').length,
    statedPurpose: request.values.purpose ?? '',
  };
}

export function installSubmit(core: Core): void {
  const { state, store } = core;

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
        const o = core.sceneObject(project.id, id);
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
        { label: 'Locked Set', value: `${core.lockedCount(project.id)} objects` },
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
    return [{ label: actionText(action), value: 'Done on sample data' }];
  }

  /** The property a Change writes, and the value it writes: the named property, or the one its kind fixes. */
  function writeOf(request: ActionRequest, kind: ChangeKind, named: string | null): { property: string; after: string } {
    if (named !== null) return { property: named, after: request.values?.value ?? 'Changed' };
    if (isPropertySet(request)) return { property: 'Value', after: request.values?.value ?? 'Changed' };
    return { property: propertyFor(kind, request.values), after: afterValue(kind, request.values) };
  }

  function buildChange(request: ActionRequest, project: Project, objects: SceneObject[], kind: ChangeKind, named: string | null): Change {
    const person = request.requestedBy ?? core.person();
    const { property, after } = writeOf(request, kind, named);
    const items: ChangeItem[] = objects.map((o) => ({
      objectId: o.id,
      objectName: o.name,
      property,
      // A value the scene table does not hold (a light's settings) is described by the request, else "Not set".
      before: o.props[property] ?? request.values?.before ?? 'Not set',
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
        named,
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
      createdAt: core.now(),
      decidedAt: null,
      verdictAt: null,
      recordId: null,
      reversible: false,
      notReversibleReason: kind === 'free-script' ? FREE_SCRIPT_NOT_REVERSIBLE : null,
      costCents: 0,
      standingApproval: standingApprovalEligibility(kind, items),
      script: scriptOf(request, kind),
      strictest: kind === 'free-script',
      recoveryPointId: null,
      afterCheck: null,
      reversedVia: null,
    };
  }

  /** The Quote's label: an Extension Command's is the Guard's own; a picture's still comes from the request. */
  function quoteLabel(request: ActionRequest, t: Classification, describe: string): string {
    if (t.extension && t.command) return `${t.extension.name}: ${t.command.description.replace(/\.$/, '')}`;
    return request.paid?.label ?? describe;
  }

  function submit(request: ActionRequest): RequestOutcome {
    // The shape first, for every caller: the AI side through tools.submit and the Guard's own areas alike.
    const shape = requestShapeProblem(request);
    if (shape) core.fail('invalid-input', shape);
    const project = core.project(request.projectId);
    const person = request.requestedBy ?? core.person();
    const knownRole = isKnownRole(request.role);
    const role = knownRole ? request.role : null;
    const classified = classify(request, state.extensions);
    const c = classified.ok ? classified.classification : null;
    const level = c?.level ?? null;
    const requestedIds = request.objectIds ?? [];
    const objects = requestedIds
      .map((id) => state.scene.find((o) => o.id === id && o.projectId === project.id))
      .filter((o): o is SceneObject => Boolean(o));
    const missing = requestedIds.filter((id) => !objects.some((o) => o.id === id));
    // The kind of a Change is the strictest of its action's kind and the kind of the property it writes.
    const actionKind = c?.kind ?? null;
    const named = namedProperty(request, actionKind);
    const namedKind = named !== null ? propertyKind(named, objects) : null;
    const kind: ChangeKind | null = !actionKind
      ? null
      : isPropertySet(request)
        ? namedKind
        : namedKind
          ? strictestKind(actionKind, namedKind)
          : actionKind;
    const names = requestedIds.map((id) => objects.find((o) => o.id === id)?.name ?? id);
    const describe =
      c?.paid && c.extension && c.command
        ? quoteLabel(request, c, '')
        : (request.paid?.label ?? (kind ? titleFor(request, kind, names, named) : actionText(request.action)));

    store.appendHistory({
      projectId: project.id,
      kind: 'request',
      summary: `${role ? roleLabels[role] : 'A request with no known Role'} asked: ${describe}.`,
      person: person.name,
      role,
      level,
    });
    store.emit(['history'], project.id);

    const refuse = (code: RefusalCode, reason: string, objectNames: string[] = []): RequestOutcome => {
      const refusal: Refusal = { code, reason, objectNames };
      core.recordRefusal(project.id, refusal, { person, role, level }, describe);
      return { status: 'refused', refusal };
    };

    // 0. Only the ten Roles on the Guard's own list may ask
    if (!knownRole) return refuse('unknown-action', unknownRoleReason(request.role));

    // 0b. Nothing is asked of an archived Project
    if (project.archived) return refuse('project-archived', projectArchivedReason(project.name));

    // 1. Only what the Guard's tables know: a Typed Action on its list, an Extension Command in the Hub, switched on
    if (!classified.ok) return refuse(classified.code, classified.reason);
    const t = classified.classification;

    // 2. No Attached Scene
    if (needsScene(request) && !project.attachedScene) return refuse('no-attached-scene', noSceneReason(project.name));

    // 2b. 3ds Max must be free for anything that touches the scene: Sthyra OS waits and never interrupts it
    if (needsScene(request)) {
      const problem = core.maxProblem(project.id);
      if (problem) return refuse(problem.code, problem.reason);
    }

    // 3. Only objects in the scene table
    if (missing.length > 0) {
      return refuse('unknown-object', unknownObjectReason(missing, project.attachedScene?.fileName ?? project.name), missing);
    }

    // 4. A paid step needs a positive whole amount; every Connector it uses must be one the Hub knows.
    //    An Extension Command's amount and Connector are its own, from the Hub; the request's are ignored.
    let amountCents = 0;
    if (t.paid) {
      if (t.command) {
        if (!isValidAmount(t.priceCents)) return refuse('invalid-amount', unpricedCommandReason(request.action));
        amountCents = t.priceCents;
      } else {
        const amount: unknown = request.paid ? request.paid.amountCents : t.priceCents;
        if (!isValidAmount(amount)) return refuse('invalid-amount', INVALID_AMOUNT_REASON);
        amountCents = amount;
      }
    }
    const used: (string | null)[] = [];
    if (t.command) {
      if (t.paid || t.connectorId) used.push(t.connectorId);
    } else if (t.paid || t.connectorId) {
      used.push(t.connectorId ?? request.paid?.connectorId ?? null);
    }
    if (request.sendsPicture) used.push(request.sendsPicture.connectorId ?? null);
    const connectors: Connector[] = [];
    for (const id of used) {
      const connector = id ? state.connectors.find((x) => x.id === id) : undefined;
      if (!connector) return refuse('unknown-connector', unknownConnectorReason(id));
      connectors.push(connector);
    }

    // 4b. A picture or film is made only through a Connector that makes them
    if (t.sendsPicture && connectors[0] && !PICTURE_CONNECTORS.includes(connectors[0].id)) {
      return refuse('unknown-connector', notPictureConnectorReason(connectors[0].name));
    }
    const sendsPicture = Boolean(request.sendsPicture) || t.sendsPicture;

    // 5. Nothing leaves an NDA Project: no picture, and no Connector that is unavailable on NDA
    if (project.setting === 'nda') {
      const blocked = connectors.find((x) => !x.availableOnNda) ?? (sendsPicture ? connectors[connectors.length - 1] : undefined);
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
      const label = quoteLabel(request, t, describe);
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
        createdAt: core.now(),
        decidedAt: null,
        decidedBy: null,
      };
      state.quotes.push(quote);
      if (sendsPicture) core.quoteSendsPicture[quote.id] = true;
      if (t.command) core.quoteAction[quote.id] = request.action;
      store.appendHistory({
        projectId: project.id,
        kind: 'quote',
        summary: `Quote ${quote.id}: ${label}, ${formatUsd(amountCents)} through ${quote.connectorName}.`,
        person: person.name,
        role: request.role,
        level,
      });
      store.emit(['conversation', 'history'], project.id);
      core.notifyQuote(quote);
      return { status: 'quoted', quoteId: quote.id, warning: quote.warning };
    }

    // 7. Look and Add run at once
    if (t.level !== 'change') return { status: 'done', level: t.level, rows: lookRows(request, project, t.level) };

    // 8. A Change writes only a property the Guard can classify. Render settings belong to the scene, not to objects.
    if (!kind) return refuse('unknown-property', unknownPropertyReason(named ?? request.values?.property, names));
    if (actionKind === 'render-settings') {
      if (requestedIds.length > 0) return refuse('unknown-property', RENDER_SETTINGS_OBJECTS_REASON, names);
      if (named !== null && Object.prototype.hasOwnProperty.call(PROPERTY_KINDS, named)) {
        return refuse('unknown-property', notRenderSettingReason(named));
      }
    }

    // 9. The Locked Set refuses shape, position and removal: for the kind as classified, and for every item that
    //    writes a fingerprinted property or the layer of a locked object, whatever kind the Change claims
    const written = writeOf(request, kind, named).property;
    const locked = lockedWriteBlock(
      kind,
      objects.map((o) => ({ name: o.name, locked: o.locked, property: written })),
    );
    if (locked.length > 0) return refuse('locked-set', lockedSetReason(locked), locked);

    const change = buildChange(request, project, objects, kind, named);
    state.changes.push(change);

    // 10. Covered by a Standing Approval in this session: same kind, request kind, action and property, every
    //     target in its group, the new Change eligible on live state, and the session active (not interrupted)
    const session = core.session(project.id);
    const standing =
      session.state === 'active'
        ? session.standingApprovals.find(
            (sa) => sa.sessionId === session.id && standingApprovalCovers(scopeOfApproval(sa), scopeOfChange(change)),
          )
        : undefined;
    if (standing && change.standingApproval.eligible) {
      change.approvalVia = 'standing-approval';
      change.decidedBy = standing.grantedBy;
      change.decidedAt = core.now();
      // The write is one step. If it fails, nothing stays written, the Change waits for a person, History says so,
      // and the caller is told exactly that: a Change exists and was not applied.
      try {
        applyChange(core, change);
      } catch (error) {
        const reason = error instanceof GuardError ? error.message : 'The Change could not be written, so nothing was changed.';
        change.approvalVia = null;
        change.decidedBy = null;
        change.decidedAt = null;
        store.appendHistory({
          projectId: project.id,
          kind: 'refusal',
          summary: putBackText(change.id, reason),
          person: person.name,
          role: change.role,
          level: 'change',
          changeId: change.id,
        });
        core.addTaskFor(change);
        core.touch(project.id, changeActivityText(change));
        store.emit(['changes', 'conversation', 'history', 'tasks'], project.id);
        core.notifyChange(change);
        throw new GuardError(error instanceof GuardError ? error.code : 'invalid-state', putBackText(change.id, reason), { changeId: change.id });
      }
      store.appendHistory({
        projectId: project.id,
        kind: 'approval',
        summary: `Applied ${change.id} under the Standing Approval for ${changeKindLabels[kind]} on ${standing.group.name}: ${change.title}.`,
        person: standing.grantedBy.name,
        role: change.role,
        level: 'change',
        changeId: change.id,
      });
      store.appendHistory({
        projectId: project.id,
        kind: 'change-record',
        summary: `Change Record ${change.recordId} written: ${change.title}.`,
        person: standing.grantedBy.name,
        role: change.role,
        level: 'change',
        changeId: change.id,
      });
      core.addTaskFor(change);
      core.touch(project.id, changeActivityText(change));
      store.emit(['changes', 'conversation', 'history', 'tasks', 'scene'], project.id);
      core.notifyChange(change);
      return { status: 'applied-under-standing-approval', changeId: change.id };
    }

    // 11. Wait for a person
    core.addTaskFor(change);
    core.touch(project.id, changeActivityText(change));
    store.emit(['changes', 'conversation', 'tasks'], project.id);
    core.notifyChange(change);
    return { status: 'awaiting-decision', changeId: change.id };
  }

  core.submit = submit;
  core.quote = (input): QuoteResult => {
    const outcome = submit({
      projectId: input.projectId,
      role: input.role,
      requestKind: 'typed-action',
      action: 'picture.generate',
      paid: { connectorId: input.connectorId, amountCents: input.amountCents, label: input.label },
      sendsPicture: input.sendsPicture ? { connectorId: input.connectorId } : undefined,
      requestedBy: input.requestedBy,
    });
    if (outcome.status === 'quoted') {
      if (input.onRan) core.quoteRan[outcome.quoteId] = input.onRan;
      return outcome;
    }
    if (outcome.status === 'refused') return outcome;
    throw new Error(`A paid step answered ${outcome.status}.`);
  };
}
