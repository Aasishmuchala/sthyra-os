// Writing an approved Change into the scene table, and writing values back.

import { GuardError, type Change, type MediaRef } from '../../types';
import { media } from '../data/clock';
import { makeRecord } from '../data/changes';
import { lockedSetReason } from '../rules';
import { lockedTargets, type Core } from '../kernel';

/** Scene objects a restore took out of the scene, by id. They may come back when a later restore brings them back. */
export function removedObjects(core: Core): Record<string, true> {
  return core.area<Record<string, true>>('removedObjects', () => ({}));
}

/**
 * Whether an item names a scene object (one there now, or one a restore took out). Some Changes name files or the
 * render settings instead; those are kept by their own area and never written to the scene table.
 */
export function namesSceneObject(core: Core, objectId: string): boolean {
  return core.state.scene.some((o) => o.id === objectId) || Object.prototype.hasOwnProperty.call(removedObjects(core), objectId);
}

/** The names of a Change's targets that are no longer in its Project's scene. */
export function missingTargets(core: Core, change: { projectId: string; items: { objectId: string; objectName: string }[] }): string[] {
  const gone = change.items.filter(
    (item) => namesSceneObject(core, item.objectId) && !core.state.scene.some((o) => o.id === item.objectId && o.projectId === change.projectId),
  );
  return [...new Set(gone.map((i) => i.objectName))];
}

export function goneReason(names: string[]): string {
  const list = names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `${list} ${names.length > 1 ? 'are' : 'is'} no longer in the scene, so nothing can be written to ${names.length > 1 ? 'them' : 'it'}.`;
}

/** The sample region renders: the pictures that show a group in a given material. */
export function regionMedia(projectId: string, objectIds: string[], material: string | undefined): MediaRef | null {
  if (typeof material !== 'string' || !material || objectIds.length === 0) return null;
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

/** The plain reason a write cannot be made: the object is gone, or the property or value is not text. */
function writeProblem(core: Core, objectId: string, property: unknown, value: unknown): string | null {
  if (typeof property !== 'string' || typeof value !== 'string') return 'A value to write is not text, so nothing was written.';
  if (!core.state.scene.some((o) => o.id === objectId)) return `${objectId} is no longer in the scene, so nothing was written to it.`;
  return null;
}

/**
 * Writes one property of one object; the Layer property moves the object to that layer. Writing to an object that
 * is no longer in the scene, or a property or value that is not text, is an error, never a silent return.
 */
export function writeProp(core: Core, objectId: string, property: string, value: string): void {
  const problem = writeProblem(core, objectId, property, value);
  if (problem) throw new GuardError('invalid-state', problem);
  const object = core.state.scene.find((o) => o.id === objectId)!;
  object.props[property] = value;
  if (property === 'Layer') object.layer = value;
}

/** Writes several values as one step: if any write fails, the ones already made are put back and the error stands. */
export function writeAll(core: Core, all: { objectId: string; property: string; value: string }[]): void {
  // Only items that name scene objects are written to the scene table; files and settings are their area's.
  const writes = all.filter((w) => namesSceneObject(core, w.objectId));
  for (const w of writes) {
    const problem = writeProblem(core, w.objectId, w.property, w.value);
    if (problem) throw new GuardError('invalid-state', problem);
  }
  const done: { objectId: string; property: string; had: boolean; before: string; layer: string }[] = [];
  try {
    for (const w of writes) {
      const object = core.state.scene.find((o) => o.id === w.objectId)!;
      done.push({ objectId: w.objectId, property: w.property, had: Object.prototype.hasOwnProperty.call(object.props, w.property), before: object.props[w.property], layer: object.layer });
      writeProp(core, w.objectId, w.property, w.value);
    }
  } catch (error) {
    for (const d of done.reverse()) {
      const object = core.state.scene.find((o) => o.id === d.objectId);
      if (!object) continue;
      if (d.had) object.props[d.property] = d.before;
      else delete object.props[d.property];
      object.layer = d.layer;
    }
    throw error instanceof GuardError ? error : new GuardError('invalid-state', 'The write could not be finished, so every value was put back.');
  }
}

/**
 * Writes the new values into the scene table and the Change Record. The last backstop of the Locked Set: nothing is
 * written when any item would move, reshape or set aside an object that is locked now.
 */
export function applyChange(core: Core, change: Change): void {
  const locked = lockedTargets(core, change);
  if (locked.length > 0) throw new GuardError('locked-set', lockedSetReason(locked), { objectNames: locked });
  // Everything that can fail is worked out before the first write: the targets, the values, the record, the media.
  const gone = missingTargets(core, change);
  if (gone.length > 0) throw new GuardError('invalid-state', goneReason(gone), { objectNames: gone });
  const after = typeof change.items[0]?.after === 'string' ? change.items[0].after : undefined;
  const afterMedia =
    change.kind !== 'assign-material'
      ? change.afterMedia
      : change.id === 'chg-0147'
        ? media('ba-after.jpg', 'West facade in travertine, region render')
        : regionMedia(change.projectId, change.group.objectIds, after);
  const record = change.kind !== 'free-script' ? makeRecord(change, core.now()) : null;

  // The writes, as one step: on any failure the values already written are put back and no record is kept.
  writeAll(
    core,
    change.items.map((item) => ({ objectId: item.objectId, property: item.property, value: item.after })),
  );
  if (record) {
    core.state.records = core.state.records.filter((r) => r.changeId !== change.id);
    core.state.records.push(record);
    change.recordId = record.id;
    change.reversible = true;
  }
  change.afterMedia = afterMedia;
  change.state = 'awaiting-verdict';
  change.applyProgress = null;
  core.mark(change.id);
}
