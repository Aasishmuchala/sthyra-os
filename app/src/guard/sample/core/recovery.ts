// Recovery Points (rule RP): at most five per Project, kept beside the scene in _sthyra_recovery.
// Restoring one is a Change at the strictest setting, made by a person; what it discards is worked out again
// when it runs, on live state.

import type { GuardClient } from '../../client';
import type { Change, RecoveryPoint, RecoveryPointReason, RestoreOutcome, RestorePreview } from '../../types';
import { formatDateTime, plural } from '../../../lib/format';
import { fingerprintDifference } from '../rules';
import type { Core, SceneEdit } from '../kernel';
import { clone, type SceneObject } from '../store';
import { removedObjects, writeProp } from './apply';

const KEEP = 5;
const MB = 1024 * 1024;

/**
 * Whether `a` came before `b`: by the order of writes the Guard recorded when both have one (a point when it was
 * taken, a Change when it wrote), and by time only for seeded records.
 */
function before(core: Core, a: { id: string; at: string }, b: { id: string; at: string }): boolean {
  const sa = core.state.sequence[a.id];
  const sb = core.state.sequence[b.id];
  if (sa !== undefined && sb !== undefined) return sa < sb;
  if (a.at !== b.at) return a.at < b.at;
  return (sa ?? 0) < (sb ?? 0);
}

/** The Change of the Project being applied now, if any. */
export function applyingChange(core: Core, projectId: string): Change | undefined {
  return core.state.changes.find((c) => c.projectId === projectId && c.state === 'applying');
}

/** Refuses a step that would pull the scene from under a Change being applied. */
export function refuseWhileApplying(core: Core, projectId: string, what: string): void {
  const change = applyingChange(core, projectId);
  if (change) core.fail('invalid-state', `${change.id} is being applied. Wait until it is applied before you ${what}.`);
}

/** Refuses a record of one scene being used on another: the record acts only on the scene it was made in. */
export function requireSameScene(core: Core, projectId: string, recordName: string, sceneFileName: string): void {
  const project = core.project(projectId);
  const attached = project.attachedScene?.fileName ?? null;
  if (attached !== sceneFileName) {
    core.fail(
      'invalid-state',
      attached
        ? `${recordName} belongs to ${sceneFileName}, but the Attached Scene is ${attached}. Attach ${sceneFileName} to use it.`
        : `${recordName} belongs to ${sceneFileName}, and ${project.name} has no Attached Scene. Attach ${sceneFileName} to use it.`,
    );
  }
}

const pointKey = (p: RecoveryPoint) => ({ id: p.id, at: p.takenAt });
const appliedKey = (c: Change) => ({ id: c.id, at: c.decidedAt ?? c.createdAt });

/** A Project's Recovery Points, newest first. */
export function pointsOf(core: Core, projectId: string): RecoveryPoint[] {
  return core.state.recoveryPoints
    .filter((p) => p.projectId === projectId)
    .sort((a, b) => (before(core, pointKey(a), pointKey(b)) ? 1 : before(core, pointKey(b), pointKey(a)) ? -1 : 0));
}

function pointOrThrow(core: Core, id: string): RecoveryPoint {
  const point = core.state.recoveryPoints.find((p) => p.id === id);
  if (!point) core.fail('not-found', `There is no Recovery Point ${id}.`);
  return point!;
}

/**
 * Drops the oldest beyond five. A point being restored is never the one dropped, and neither is a point a Free
 * Script is waiting on (its Change is applying or waiting for Keep or Reverse): those are kept beside the five.
 * A session that named a dropped point no longer names it.
 */
function prune(core: Core, projectId: string, protectId: string | null): void {
  const waitedOn = (p: RecoveryPoint) =>
    p.changeId !== null && core.state.changes.some((c) => c.id === p.changeId && (c.state === 'awaiting-verdict' || c.state === 'applying'));
  const others = pointsOf(core, projectId).filter((p) => !waitedOn(p));
  let excess = others.length - KEEP;
  for (const point of [...others].reverse()) {
    if (excess <= 0) break;
    if (point.id === protectId) continue;
    core.state.recoveryPoints = core.state.recoveryPoints.filter((p) => p.id !== point.id);
    for (const session of core.state.sessions) {
      if (session.recoveryPointId !== point.id) continue;
      session.recoveryPointId = null;
      session.recoveryPoint = null;
      core.store.emit(['session'], session.projectId);
    }
    excess -= 1;
  }
}

/** Prunes a Project's points to the five kept (and the ones a Free Script waits on). */
export function prunePoints(core: Core, projectId: string): void {
  prune(core, projectId, null);
  core.store.emit(['recovery'], projectId);
}

/** Removes a point that was taken for a step that never ran, so the list is as it was before. */
export function dropPoint(core: Core, pointId: string): void {
  const point = core.state.recoveryPoints.find((p) => p.id === pointId);
  if (!point) return;
  core.state.recoveryPoints = core.state.recoveryPoints.filter((p) => p.id !== pointId);
  delete core.state.sequence[pointId];
  core.store.emit(['recovery'], point.projectId);
}

/**
 * Takes a Recovery Point of the Project's Attached Scene. The caller has checked the scene and Max. With
 * `prune: false` nothing is pruned yet: the caller prunes once the step the point stands before has run.
 */
export function takePoint(
  core: Core,
  projectId: string,
  reason: RecoveryPointReason,
  changeId: string | null,
  protectId: string | null = null,
  opts: { prune?: boolean } = {},
): RecoveryPoint {
  const { state, store } = core;
  const project = core.project(projectId);
  const scene = project.attachedScene;
  if (!scene) return core.fail('invalid-state', `${project.name} has no Attached Scene, so there is nothing to take a Recovery Point of.`);
  const base = scene.fileName.replace(/\.max$/i, '');
  const numbers = state.recoveryPoints
    .filter((p) => p.projectId === projectId)
    .map((p) => Number(p.fileName.match(/_recovery_(\d+)\.max$/i)?.[1] ?? 0));
  const n = Math.max(0, ...numbers) + 1;
  const folder = `${scene.path.slice(0, Math.max(0, scene.path.lastIndexOf('\\')))}\\_sthyra_recovery`;
  const explorerSize = state.explorer.find((e) => e.projectId === projectId && e.name === scene.fileName)?.sizeBytes;
  const point: RecoveryPoint = {
    id: store.nextId('other', 'rp'),
    projectId,
    sceneFileName: scene.fileName,
    fileName: `${base}_recovery_${String(n).padStart(2, '0')}.max`,
    folder,
    takenAt: core.now(),
    takenBy: core.person().name,
    sizeBytes: explorerSize ?? 900 * MB,
    changeId,
    reason,
    method: reason === 'session-start' ? 'file-copy' : 'saved-from-max',
  };
  state.recoveryPoints.push(point);
  core.mark(point.id);
  if (opts.prune !== false) prune(core, projectId, protectId);
  store.emit(['recovery'], projectId);
  return point;
}

/** The Changes of that scene applied after the point and still in it, newest first. */
function discarded(core: Core, point: RecoveryPoint): Change[] {
  return core.state.changes
    .filter(
      (c) =>
        c.projectId === point.projectId &&
        c.sceneFileName === point.sceneFileName &&
        (c.state === 'awaiting-verdict' || c.state === 'kept') &&
        before(core, pointKey(point), appliedKey(c)),
    )
    .sort((a, b) => (before(core, appliedKey(a), appliedKey(b)) ? 1 : -1));
}

/** Compares every locked object with its fingerprint, now. */
export function compareLockedSet(core: Core, projectId: string): { objectId: string; objectName: string; what: string }[] {
  return core
    .objects(projectId)
    .filter((o) => o.locked)
    .flatMap((o) => {
      const what = fingerprintDifference(o);
      return what ? [{ objectId: o.id, objectName: o.name, what }] : [];
    });
}

/** What a restore took out, kept against the point taken just before it, so restoring that point brings it back. */
interface TakenOut {
  restoredFileName: string;
  changes: { id: string; state: Change['state']; verdictAt: string | null }[];
  edits: ({ kind: 'add'; object: SceneObject } | { kind: 'write'; objectId: string; property: string; value: string; before: string })[];
}

export function createRecovery(core: Core): GuardClient['recovery'] {
  const { state, store } = core;
  const takenOut = () => core.area<Record<string, TakenOut>>('restoreTakenOut', () => ({}));

  /** A restore writes only to objects still there; a value it cannot put back is left as it is. */
  const restoreWrite = (objectId: string, property: string, value: string) => {
    if (typeof property !== 'string' || typeof value !== 'string') return;
    if (state.scene.some((o) => o.id === objectId)) writeProp(core, objectId, property, value);
  };

  /** The window's object count follows the Project's, so attaching again keeps them in step. */
  const countBy = (projectId: string, delta: number) => {
    const project = core.project(projectId);
    if (project.objectCount !== null) project.objectCount += delta;
    const window = state.maxWindows.find((w) => w.attachedToProjectId === projectId);
    if (window) window.objectCount += delta;
  };

  /** What restoring a before-restore point brings back: what the restore after it took out. */
  function bringsBackNote(point: RecoveryPoint): string {
    const back = takenOut()[point.id];
    if (!back) return '';
    const changes = back.changes.map((c) => c.id);
    const objects = back.edits.filter((e) => e.kind === 'add').length;
    const parts = [
      ...(changes.length ? [changes.join(', ')] : []),
      ...(objects ? [plural(objects, 'object')] : []),
      ...(back.edits.some((e) => e.kind === 'write') ? ['the values written outside any Change'] : []),
    ];
    if (parts.length === 0) return '';
    return ` Restoring it brings back what the restore of ${back.restoredFileName} took out: ${parts.join(', and ')}.`;
  }

  function preview(point: RecoveryPoint): RestorePreview {
    return {
      point,
      changes: discarded(core, point).map((c) => ({ id: c.id, title: c.title, state: c.state })),
      standingApprovals: core.session(point.projectId).standingApprovals.length,
      ownWorkNote: `Anything done in 3ds Max since ${formatDateTime(point.takenAt)}, by a person or by Sthyra OS, is discarded.${bringsBackNote(point)}`,
    };
  }

  return {
    list: (projectId) =>
      core.reply(() => {
        core.project(projectId);
        return pointsOf(core, projectId);
      }),

    take: (projectId) =>
      core.reply(() => {
        const project = core.requireNotArchived(projectId);
        refuseWhileApplying(core, projectId, 'take a Recovery Point');
        if (!project.attachedScene) {
          core.fail('invalid-state', `${project.name} has no Attached Scene, so there is nothing to take a Recovery Point of.`);
        }
        core.requireMax(projectId);
        const point = takePoint(core, projectId, 'by-person', null);
        store.appendHistory({
          projectId,
          kind: 'recovery-point',
          summary: `Took Recovery Point ${point.fileName} of ${point.sceneFileName}.`,
          person: core.person().name,
        });
        store.emit(['recovery', 'history'], projectId);
        return point;
      }),

    preview: (recoveryPointId) => core.reply(() => preview(pointOrThrow(core, recoveryPointId))),

    restore: (recoveryPointId, options) =>
      core.reply((): RestoreOutcome => {
        const point = pointOrThrow(core, recoveryPointId);
        const projectId = point.projectId;
        const project = core.requireNotArchived(projectId);
        if (options?.confirm !== true) {
          core.fail('confirmation-needed', `Restoring ${point.fileName} discards work done since it was taken. Confirm to restore it.`);
        }
        refuseWhileApplying(core, projectId, 'restore a Recovery Point');
        core.requireMax(projectId);
        requireSameScene(core, projectId, point.fileName, point.sceneFileName);
        const person = core.person();

        // A Recovery Point of the present state first, then everything since the restored point, newest first:
        // the Changes applied since, and the scene edits made outside any Change (objects added, the disturbance).
        const pointSeq = state.sequence[point.id] ?? 0;
        const back = takenOut()[point.id];
        const beforeRestore = takePoint(core, projectId, 'before-restore', null, point.id);
        const out: TakenOut = { restoredFileName: point.fileName, changes: [], edits: [] };
        const undone = discarded(core, point);
        const edits = core.sceneEdits().filter((e) => e.projectId === projectId && e.seq > pointSeq);
        const steps = [
          ...undone.map((change) => ({ seq: state.sequence[change.id] ?? 0, undo: () => undoChange(change) })),
          ...edits.map((edit) => ({ seq: edit.seq, undo: () => undoEdit(edit) })),
        ].sort((a, b) => b.seq - a.seq);
        for (const step of steps) step.undo();
        const undoneEdits = new Set(edits);
        const kept = core.sceneEdits().filter((e) => !undoneEdits.has(e));
        core.sceneEdits().splice(0, core.sceneEdits().length, ...kept);
        takenOut()[beforeRestore.id] = out;

        // A before-restore point brings back what the restore after it took out, oldest first, placed just before
        // the point in the order of writes: an older restore takes it out again, restoring this point again does not.
        const broughtBack: Change[] = [];
        if (back) {
          delete takenOut()[point.id];
          let seq = pointSeq - 0.5;
          const step = 0.5 / (back.changes.length + back.edits.length + 1);
          for (const entry of [...back.edits].reverse()) {
            seq += step;
            if (entry.kind === 'add') {
              if (!state.scene.some((o) => o.id === entry.object.id)) {
                state.scene.push(clone(entry.object));
                delete removedObjects(core)[entry.object.id];
                countBy(projectId, 1);
              }
              core.sceneEdits().push({ projectId, kind: 'add', objectId: entry.object.id, seq });
            } else {
              restoreWrite(entry.objectId, entry.property, entry.value);
              core.sceneEdits().push({ projectId, kind: 'write', objectId: entry.objectId, property: entry.property, before: entry.before, seq });
            }
          }
          for (const saved of [...back.changes].reverse()) {
            const change = state.changes.find((c) => c.id === saved.id);
            if (!change || change.state !== 'reversed' || change.reversedVia !== 'recovery-point') continue;
            const record = state.records.find((r) => r.changeId === change.id);
            if (record) for (const item of record.items) restoreWrite(item.objectId, item.property, item.after);
            else for (const effect of state.scriptEffects[change.id] ?? []) restoreWrite(effect.objectId, effect.property, effect.after);
            seq += step;
            state.sequence[change.id] = seq;
            change.state = saved.state;
            change.reversedVia = null;
            change.verdictAt = saved.verdictAt;
            core.syncTasks(change);
            broughtBack.push(change);
          }
          core.sceneEdits().sort((a, b) => a.seq - b.seq);
        }

        function undoChange(change: Change): void {
          out.changes.push({ id: change.id, state: change.state, verdictAt: change.verdictAt });
          const record = state.records.find((r) => r.changeId === change.id);
          if (record) {
            for (const item of record.items) restoreWrite(item.objectId, item.property, item.before);
          } else {
            for (const effect of [...(state.scriptEffects[change.id] ?? [])].reverse()) {
              restoreWrite(effect.objectId, effect.property, effect.before);
            }
          }
          change.state = 'reversed';
          change.reversedVia = 'recovery-point';
          change.verdictAt = core.now();
          core.syncTasks(change);
        }

        function undoEdit(edit: SceneEdit): void {
          if (edit.kind === 'write') {
            const object = state.scene.find((o) => o.id === edit.objectId);
            if (object) out.edits.push({ kind: 'write', objectId: edit.objectId, property: edit.property, value: object.props[edit.property] ?? '', before: edit.before });
            restoreWrite(edit.objectId, edit.property, edit.before);
            return;
          }
          const at = state.scene.findIndex((o) => o.id === edit.objectId && o.projectId === projectId);
          if (at < 0) return;
          out.edits.push({ kind: 'add', object: clone(state.scene[at]) });
          removedObjects(core)[edit.objectId] = true;
          state.scene.splice(at, 1);
          countBy(projectId, -1);
        }
        const session = core.session(projectId);
        const dropped = session.standingApprovals.length;
        session.standingApprovals = [];

        const meta = state.lockedSets[projectId];
        if (meta) {
          meta.lastCheckedAt = core.now();
          meta.lastCheckResult = compareLockedSet(core, projectId).length > 0 ? 'differs' : 'unchanged';
        }

        const count = plural(undone.length, 'Change');
        store.appendHistory({
          projectId,
          kind: 'recovery-point',
          summary: `Took Recovery Point ${beforeRestore.fileName} before restoring ${point.fileName}.`,
          person: person.name,
          level: 'change',
        });
        store.appendHistory({
          projectId,
          kind: 'recovery-point',
          summary: `Restored Recovery Point ${point.fileName}. ${count} ${undone.length === 1 ? 'is' : 'are'} no longer in the scene${undone.length ? `: ${undone.map((c) => c.id).join(', ')}` : ''}.${broughtBack.length ? ` Back in the scene: ${broughtBack.map((c) => c.id).join(', ')}.` : ''}`,
          person: person.name,
          level: 'change',
        });
        const scene = project.attachedScene?.fileName ?? point.sceneFileName;
        core.say(projectId, { kind: 'guard' }, [
          {
            type: 'notice',
            tone: 'warning',
            text: `Restored ${point.fileName} in ${scene}. ${count} ${undone.length === 1 ? 'is' : 'are'} no longer in the scene${dropped ? `, and ${plural(dropped, 'Standing Approval')} ${dropped === 1 ? 'was' : 'were'} dropped` : ''}. A Recovery Point of the state before the restore is ${beforeRestore.fileName}.`,
          },
        ]);
        core.touch(projectId, `Restored Recovery Point ${point.fileName}`);
        store.emit(['recovery', 'changes', 'conversation', 'history', 'tasks', 'session', 'max', 'locked-set', 'scene', 'projects'], projectId);
        for (const change of [...undone, ...broughtBack]) core.notifyChange(change);
        return { point, beforeRestore, reversedChangeIds: undone.map((c) => c.id) };
      }),
  };
}
