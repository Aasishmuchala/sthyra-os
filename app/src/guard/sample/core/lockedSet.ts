// The Locked Set and the scene table (rule LS). Locking records each object's fingerprint; a check compares
// every locked object with it again. The scene table is a Look for a person: pages only.

import type { GuardClient, SceneTableMethods } from '../../client';
import type { LockedSet, LockedSetCheck, ObjectPage, SceneObjectRow } from '../../types';
import { roleLabels } from '../../labels';
import { formatCount, plural } from '../../../lib/format';
import { SET_ASIDE_LAYER, fingerprintOf } from '../rules';
import type { SceneObject } from '../store';
import type { Core } from '../kernel';
import { compareLockedSet } from './recovery';

/** "a, b and c", or "a, b, c and 4 more". */
function firstThree(names: string[]): string {
  if (names.length <= 1) return names.join('');
  if (names.length <= 3) return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `${names.slice(0, 3).join(', ')} and ${formatCount(names.length - 3)} more`;
}

export function createLockedSet(core: Core): GuardClient['lockedSet'] {
  const { state, store } = core;

  function view(projectId: string): LockedSet {
    core.project(projectId);
    const meta = state.lockedSets[projectId];
    const toEntry = (o: SceneObject) => ({ objectId: o.id, name: o.name, layer: o.layer });
    return {
      projectId,
      count: core.lockedCount(projectId),
      examples: core
        .objects(projectId)
        .filter((o) => o.locked)
        .slice(0, 20)
        .map(toEntry),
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
    return core.fail('not-found', `There is no Locked Set proposal ${id}.`);
  }

  function lockObjects(projectId: string, objects: SceneObject[]): LockedSet {
    const meta = state.lockedSets[projectId];
    const moved = objects.filter((o) => !o.locked);
    for (const object of moved) {
      object.locked = true;
      object.fingerprint = fingerprintOf(object);
    }
    const ids = new Set(objects.map((o) => o.id));
    meta.unlockedRecently = meta.unlockedRecently.filter((id) => !ids.has(id));
    if (moved.length > 0) {
      store.appendHistory({
        projectId,
        kind: 'locked-set',
        summary: `Locked ${plural(moved.length, 'object')}: ${firstThree(moved.map((o) => o.name))}.`,
        person: core.person().name,
      });
    }
    // An open approval sheet refreshes its lock markers and its Standing Approval checkbox.
    store.emit(['locked-set', 'history', 'projects', 'changes', 'conversation', 'scene'], projectId);
    return view(projectId);
  }

  function sceneName(projectId: string): string {
    const project = core.project(projectId);
    return project.attachedScene?.fileName ?? project.name;
  }

  return {
    get: (projectId) => core.reply(() => view(projectId)),
    acceptProposal: (id) =>
      core.reply(() => {
        const { projectId, meta, proposal } = findProposal(id);
        core.requireNotArchived(projectId);
        let known = 0;
        for (const objectId of proposal.objectIds) {
          const object = state.scene.find((o) => o.id === objectId && o.projectId === projectId);
          if (object && !object.locked) {
            object.locked = true;
            object.fingerprint = fingerprintOf(object);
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
          person: core.person().name,
          role: proposal.proposedBy,
        });
        // An open approval sheet refreshes its lock markers and its Standing Approval checkbox.
        store.emit(['locked-set', 'history', 'projects', 'changes', 'conversation', 'scene'], projectId);
        return view(projectId);
      }),
    dismissProposal: (id) =>
      core.reply(() => {
        const { projectId, meta, proposal } = findProposal(id);
        core.requireNotArchived(projectId);
        meta.proposals = meta.proposals.filter((p) => p.id !== id);
        store.appendHistory({
          projectId,
          kind: 'locked-set',
          summary: `Dismissed a proposal to lock ${proposal.count} objects.`,
          person: core.person().name,
          role: proposal.proposedBy,
        });
        store.emit(['locked-set', 'history'], projectId);
        return view(projectId);
      }),
    unlock: (projectId, objectIds) =>
      core.reply(() => {
        core.requireNotArchived(projectId);
        const meta = state.lockedSets[projectId];
        const wanted = new Set(objectIds);
        const moved = core.objects(projectId).filter((o) => o.locked && wanted.has(o.id));
        for (const object of moved) {
          object.locked = false;
          object.fingerprint = null;
          meta.unlockedRecently = [object.id, ...meta.unlockedRecently.filter((id) => id !== object.id)];
        }
        if (moved.length > 0) {
          store.appendHistory({
            projectId,
            kind: 'locked-set',
            summary: `Unlocked ${plural(moved.length, 'object')}: ${firstThree(moved.map((o) => o.name))}. The AI may now ask to move, reshape or remove ${moved.length === 1 ? 'it' : 'them'}.`,
            person: core.person().name,
          });
        }
        // An open approval sheet refreshes its lock markers and its Standing Approval checkbox.
        store.emit(['locked-set', 'history', 'projects', 'changes', 'conversation', 'scene'], projectId);
        return view(projectId);
      }),
    lock: (projectId, objectIds) =>
      core.reply(() => {
        core.requireNotArchived(projectId);
        const wanted = new Set(objectIds);
        return lockObjects(
          projectId,
          core.objects(projectId).filter((o) => wanted.has(o.id)),
        );
      }),
    lockLayer: (projectId, layer) =>
      core.reply(() => {
        core.requireNotArchived(projectId);
        const objects = core.objects(projectId).filter((o) => o.layer === layer);
        if (objects.length === 0) core.fail('not-found', `There is no layer ${layer} in ${sceneName(projectId)}.`);
        return lockObjects(projectId, objects);
      }),
    lockSelection: (projectId) =>
      core.reply(() => {
        core.requireNotArchived(projectId);
        const names = new Set(state.maxStatus[projectId]?.selection.names ?? []);
        const objects = core.objects(projectId).filter((o) => names.has(o.name));
        if (objects.length === 0) core.fail('invalid-state', `Nothing is selected in ${sceneName(projectId)}.`);
        return lockObjects(projectId, objects);
      }),
    check: (projectId) =>
      core.reply((): LockedSetCheck => {
        core.project(projectId);
        core.requireMax(projectId);
        const differing = compareLockedSet(core, projectId);
        const count = core.lockedCount(projectId);
        const meta = state.lockedSets[projectId];
        meta.lastCheckedAt = core.now();
        meta.lastCheckResult = differing.length ? 'differs' : 'unchanged';
        store.emit(['locked-set'], projectId);
        return {
          checkedAt: meta.lastCheckedAt,
          result: meta.lastCheckResult,
          objectsChecked: count,
          seconds: Math.max(0.1, Math.round(count / 10) / 10),
          differing,
        };
      }),
    refingerprint: (projectId, objectIds, options) =>
      core.reply(() => {
        core.requireNotArchived(projectId);
        if (options?.confirm !== true) {
          core.fail('confirmation-needed', 'Taking the present state as the locked state needs your confirmation.');
        }
        core.requireMax(projectId);
        const wanted = new Set(objectIds);
        const objects = core.objects(projectId).filter((o) => o.locked && wanted.has(o.id));
        if (objects.length === 0) core.fail('invalid-input', 'None of these objects are in the Locked Set.');
        for (const object of objects) object.fingerprint = fingerprintOf(object);
        store.appendHistory({
          projectId,
          kind: 'locked-set',
          summary: `Took the present state of ${firstThree(objects.map((o) => o.name))} as the locked state.`,
          person: core.person().name,
        });
        store.emit(['locked-set', 'history'], projectId);
        return view(projectId);
      }),
  };
}

export function createSceneTable(core: Core): SceneTableMethods {
  const row = (o: SceneObject): SceneObjectRow => ({
    objectId: o.id,
    name: o.name,
    layer: o.layer,
    kind: o.kind,
    locked: o.locked,
    setAside: o.layer === SET_ASIDE_LAYER,
    material: o.props.Material && o.props.Material !== 'None' ? o.props.Material : null,
    origin: o.origin,
  });

  return {
    objects: (projectId, query = {}) =>
      core.reply((): ObjectPage => {
        const project = core.project(projectId);
        const all = core.objects(projectId);
        const selected = new Set(core.state.maxStatus[projectId]?.selection.names ?? []);
        const text = query.text?.trim().toLowerCase();
        const matching = all.filter(
          (o) =>
            (!text || o.name.toLowerCase().includes(text)) &&
            (query.layer === undefined || o.layer === query.layer) &&
            (query.locked === undefined || o.locked === query.locked) &&
            (!query.selectedOnly || selected.has(o.name)),
        );
        const offset = Math.max(0, Math.floor(query.offset ?? 0));
        const limit = Math.min(200, Math.max(1, Math.floor(query.limit ?? 50)));
        const layers = new Map<string, { name: string; total: number; locked: number }>();
        for (const o of all) {
          const entry = layers.get(o.layer) ?? { name: o.layer, total: 0, locked: 0 };
          entry.total += 1;
          if (o.locked) entry.locked += 1;
          layers.set(o.layer, entry);
        }
        const total = project.objectCount ?? all.length;
        return {
          rows: matching.slice(offset, offset + limit).map(row),
          total: matching.length,
          offset,
          limit,
          layers: [...layers.values()],
          partialNote: project.attachedScene && all.length < total ? `The sample scene lists ${formatCount(all.length)} of ${formatCount(total)} objects.` : null,
        };
      }),
  };
}
