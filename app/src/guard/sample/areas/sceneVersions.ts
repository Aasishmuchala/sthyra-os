// Scene versions (T6), on member `scene`: the numbered files of the Attached Scene, what changed between two of
// them, and the objects that are set aside. Saving a version is an Add: always a new numbered file, never over one.
// Bringing set-aside objects back is `decisions.reverse` on their Change, so it needs nothing here.

import type { SceneVersionsMethods } from '../../client';
import type { Change, ChangeKind, SceneComparison, SceneComparisonRow, SceneVersion, SetAsideObject } from '../../types';
import { makeClock } from '../data/clock';
import { seedPairRows, seedVersions, versionId, type PairRows, type StoredVersion } from '../data/sceneVersions';
import { SET_ASIDE_LAYER } from '../rules';
import type { Kernel } from '../kernel';

interface AreaState {
  versions: StoredVersion[];
  pairs: PairRows;
}

const APPLIED: Change['state'][] = ['awaiting-verdict', 'kept'];

/** How an applied Change reads between two versions. Changes to paths and render settings move no object. */
const ROW_KIND: Partial<Record<ChangeKind, SceneComparisonRow['kind']>> = {
  'assign-material': 'material',
  transform: 'moved',
  reshape: 'reshaped',
  'set-aside': 'set-aside',
};

export function createSceneVersions(k: Kernel): SceneVersionsMethods {
  const clock = makeClock(k.clock());
  const area = k.area<AreaState>('sceneVersions', () => ({ versions: seedVersions(clock), pairs: seedPairRows() }));

  /** The Project's versions, oldest first. */
  const own = (projectId: string) => area.versions.filter((v) => v.projectId === projectId).sort((a, b) => a.version - b.version);

  const view = (v: StoredVersion): SceneVersion => {
    const { path: _path, ...rest } = v;
    return { ...rest, isAttached: k.project(v.projectId).attachedScene?.fileName === v.fileName };
  };

  function versionOf(projectId: string, id: string): StoredVersion {
    const found = area.versions.find((v) => v.id === id && v.projectId === projectId);
    if (!found) k.fail('not-found', `There is no version ${id} of this Project's scene.`);
    return found!;
  }

  /** The rows of the Changes applied to `fileName` after `since`, in the order they were applied. */
  function rowsSince(projectId: string, fileName: string, since: string): SceneComparisonRow[] {
    const applied = k.state.changes
      .filter((c) => c.projectId === projectId && c.sceneFileName === fileName && APPLIED.includes(c.state) && (c.decidedAt ?? '') >= since)
      .sort((a, b) => (a.decidedAt ?? '').localeCompare(b.decidedAt ?? '') || a.id.localeCompare(b.id));
    return applied.flatMap((change) =>
      change.items.flatMap((item): SceneComparisonRow[] => {
        const object = k.objects(projectId).find((o) => o.id === item.objectId);
        const kind = change.kind === 'set-property' ? (object?.kind === 'light' ? 'light' : 'reshaped') : ROW_KIND[change.kind];
        if (!kind) return [];
        const detail = change.kind === 'set-property' ? `${item.property} ${item.before} to ${item.after}` : `${item.before} to ${item.after}`;
        return [{ kind, objectName: item.objectName, detail, locked: object?.locked ?? item.locked, changeId: change.id }];
      }),
    );
  }

  /** A file name for version n that no version and no Explorer scene of the Project uses yet. */
  function freshName(projectId: string, current: string, start: number): { fileName: string; version: number } {
    const match = current.match(/^(.*)_v(\d+)\.max$/i);
    const base = match ? match[1] : current.replace(/\.max$/i, '');
    const width = match ? Math.max(2, match[2].length) : 2;
    const taken = new Set([
      ...area.versions.filter((v) => v.projectId === projectId).map((v) => v.fileName.toLowerCase()),
      ...k.state.explorer.filter((e) => e.projectId === projectId).map((e) => e.name.toLowerCase()),
    ]);
    let n = start;
    while (taken.has(`${base}_v${String(n).padStart(width, '0')}.max`.toLowerCase())) n += 1;
    return { fileName: `${base}_v${String(n).padStart(width, '0')}.max`, version: n };
  }

  return {
    versions: (projectId) =>
      k.reply(() => {
        k.project(projectId);
        return own(projectId).reverse().map(view);
      }),

    saveAsVersion: (projectId, note) =>
      k.reply(() => {
        const project = k.requireNotArchived(projectId);
        const scene = project.attachedScene;
        if (!scene) k.fail('invalid-state', `${project.name} has no Attached Scene, so there is nothing to save.`);
        k.requireMax(projectId);
        const applying = k.state.changes.find((c) => c.projectId === projectId && c.state === 'applying');
        if (applying) k.fail('invalid-state', `${applying.id} is being applied. Wait until it is applied before you save a new version.`);
        const versions = own(projectId);
        const previous = versions.find((v) => v.fileName === scene!.fileName) ?? versions[versions.length - 1] ?? null;
        const { fileName, version } = freshName(projectId, scene!.fileName, Math.max(0, ...versions.map((v) => v.version)) + 1);
        const folder = scene!.path.slice(0, Math.max(0, scene!.path.lastIndexOf('\\')));
        const path = folder ? `${folder}\\${fileName}` : fileName;
        const person = k.person();
        const explorerItem = k.state.explorer.find((e) => e.projectId === projectId && e.name === scene!.fileName);
        const stored: StoredVersion = {
          id: versionId(projectId, version),
          projectId,
          fileName,
          path,
          version,
          savedAt: k.now(),
          savedBy: person.name,
          sizeBytes: explorerItem?.sizeBytes ?? previous?.sizeBytes ?? 0,
          note: note?.trim() ?? '',
        };
        if (previous) {
          area.pairs[`${previous.id}>${stored.id}`] = rowsSince(projectId, scene!.fileName, previous.savedAt);
        }
        area.versions.push(stored);

        // The Project's Recovery Points and its Changes still in play follow the scene to its new file name, so a
        // restore and a Change act on the scene they were made in, under whatever name it now has.
        const oldName = scene!.fileName;
        for (const point of k.state.recoveryPoints) {
          if (point.projectId === projectId && point.sceneFileName === oldName) point.sceneFileName = fileName;
        }
        for (const change of k.state.changes) {
          if (change.projectId !== projectId || change.sceneFileName !== oldName) continue;
          if (change.state === 'rejected' || change.state === 'reversed') continue;
          change.sceneFileName = fileName;
          for (const record of k.state.records) if (record.changeId === change.id) record.sceneFileName = fileName;
        }

        // The new file becomes the Attached Scene's file: on the Project, its 3ds Max window and the Explorer.
        project.attachedScene = { ...scene!, fileName, path };
        const window = k.state.maxWindows.find((w) => w.attachedToProjectId === projectId);
        if (window) {
          window.fileName = fileName;
          window.path = path;
        }
        for (const e of k.state.explorer) if (e.projectId === projectId) e.isAttached = false;
        k.state.explorer.unshift({
          id: k.store.nextId('other', 'ex'),
          projectId,
          section: 'scenes',
          name: fileName,
          path,
          type: 'max',
          sizeBytes: stored.sizeBytes,
          modifiedAt: stored.savedAt,
          media: null,
          isAttached: true,
          note: stored.note || undefined,
        });

        k.store.appendHistory({
          projectId,
          kind: 'request',
          summary: `Saved ${scene!.fileName} as a new version, ${fileName}${stored.note ? `: ${stored.note}` : ''}. Nothing was saved over.`,
          person: person.name,
          level: 'add',
        });
        k.touch(projectId, `Saved a new version, ${fileName}`);
        k.store.emit(['scene', 'projects', 'max', 'explorer', 'history', 'recovery', 'changes'], projectId);
        return view(stored);
      }),

    compare: (projectId, fromVersionId, toVersionId) =>
      k.reply((): SceneComparison => {
        k.project(projectId);
        const a = versionOf(projectId, fromVersionId);
        const b = versionOf(projectId, toVersionId);
        if (a.id === b.id) k.fail('invalid-input', 'Choose two different versions to compare.');
        // Oldest first, whichever way round they were asked for.
        const [older, newer] = a.version < b.version ? [a, b] : [b, a];
        const between = own(projectId).filter((v) => v.version >= older.version && v.version <= newer.version);
        const rows = between.slice(1).flatMap((v, i) => area.pairs[`${between[i].id}>${v.id}`] ?? []);
        return { from: older.id, to: newer.id, computedAt: k.now(), rows };
      }),

    setAside: (projectId) =>
      k.reply((): SetAsideObject[] => {
        k.project(projectId);
        return k.state.changes
          .filter((c) => c.projectId === projectId && c.kind === 'set-aside' && APPLIED.includes(c.state))
          .sort((a, b) => (b.decidedAt ?? '').localeCompare(a.decidedAt ?? '') || b.id.localeCompare(a.id))
          .flatMap((change) =>
            change.items.flatMap((item): SetAsideObject[] => {
              const object = k.objects(projectId).find((o) => o.id === item.objectId);
              if (!object || object.layer !== SET_ASIDE_LAYER) return [];
              return [
                {
                  objectId: object.id,
                  name: object.name,
                  originalLayer: item.before,
                  setAsideAt: change.decidedAt ?? change.createdAt,
                  by: (change.decidedBy ?? change.requestedBy).name,
                  changeId: change.id,
                },
              ];
            }),
          );
      }),
  };
}
