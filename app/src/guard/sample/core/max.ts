// 3ds Max windows, sessions, and Max not being free (rule MX). Sthyra OS waits and never interrupts 3ds Max;
// anything that touches the scene is refused with a plain reason while it is not free.

import type { DemoControls, GuardClient } from '../../client';
import type { MaxInstance, MaxInstanceState, Session } from '../../types';
import { changeKindLabels } from '../../labels';
import { plural } from '../../../lib/format';
import { clone, type MaxWindow } from '../store';
import { DEV } from '../data/seats';
import type { Core } from '../kernel';
import { refuseWhileApplying, takePoint } from './recovery';

const BUSY_TEXT = 'Saving the scene.';

export function createMaxArea(core: Core): {
  max: GuardClient['max'];
  session: GuardClient['session'];
  demo: DemoControls;
} {
  const { state, store } = core;

  const windowOf = (fileName: string): MaxWindow | undefined =>
    state.maxRunning ? state.maxWindows.find((w) => w.fileName === fileName) : undefined;
  const attachedWindow = (projectId: string) => state.maxWindows.find((w) => w.attachedToProjectId === projectId);
  const inThisProject = (projectId: string, fileName: string) =>
    state.explorer.some((e) => e.projectId === projectId && e.section === 'scenes' && e.name === fileName);

  function setExplorerAttached(projectId: string, fileName: string | null): void {
    for (const item of state.explorer) {
      if (item.projectId !== projectId || item.section !== 'scenes') continue;
      item.isAttached = item.name === fileName;
      if (item.isAttached) delete item.note;
    }
  }

  /** A new session with no Standing Approvals and its own session-start Recovery Point. */
  function startSession(projectId: string): Session {
    const session: Session = {
      id: store.nextId('other', 'session'),
      projectId,
      startedAt: core.now(),
      recoveryPoint: null,
      standingApprovals: [],
      state: 'active',
      recoveryPointId: null,
    };
    state.sessions = state.sessions.filter((s) => s.projectId !== projectId);
    state.sessions.push(session);
    const point = takePoint(core, projectId, 'session-start', null);
    session.recoveryPoint = { fileName: point.fileName, takenAt: point.takenAt };
    session.recoveryPointId = point.id;
    return session;
  }

  /** Marks every attached Project's session interrupted, once, with one session entry each. */
  function interrupt(projectIds: string[], why: string): void {
    for (const projectId of projectIds) {
      const status = state.maxStatus[projectId];
      if (!status || status.interrupted) continue;
      status.interrupted = true;
      core.session(projectId).state = 'interrupted';
      store.appendHistory({ projectId, kind: 'session', summary: `Session interrupted: ${why}`, person: core.person().name });
      store.emit(['session', 'history', 'max'], projectId);
    }
  }

  const publicWindow = (w: MaxWindow): MaxInstance => core.instancesView().find((i) => i.id === w.id)!;

  const max: GuardClient['max'] = {
    status: (projectId) => core.reply(() => core.maxStatusView(projectId)),
    instances: () => core.reply(() => core.instancesView()),
    openScenes: () =>
      core.reply(() =>
        core
          .instancesView()
          .filter((w) => w.fileName && w.path && w.inProject && w.attachedToProjectId === null && w.openElsewhere === null)
          .map((w) => ({ fileName: w.fileName!, path: w.path! })),
      ),
    attach: (projectId, fileName, options = {}) =>
      core.reply(() => {
        const project = core.requireNotArchived(projectId);
        const window = windowOf(fileName);
        if (!window) core.fail('not-found', `${fileName} is not open in 3ds Max.`);
        const w = window!;
        if (project.attachedScene) core.fail('invalid-state', `Detach ${project.attachedScene.fileName} first.`);
        if (w.attachedToProjectId && w.attachedToProjectId !== projectId) {
          const other = core.project(w.attachedToProjectId);
          core.fail('invalid-state', `${fileName} is attached to ${other.name}. Detach it there first.`);
        }
        if (w.openElsewhere) {
          core.fail(
            'scene-open-elsewhere',
            `${w.openElsewhere.person.name} has ${fileName} open on ${w.openElsewhere.workstation}. Two Seats do not change one scene at the same time.`,
          );
        }
        if (!inThisProject(projectId, fileName)) {
          if (!options.linkScene) {
            core.fail('scene-not-in-project', `${fileName} is not part of ${project.name}. Link it to the Project first.`);
          }
          state.explorer.push({
            id: store.nextId('other', 'ex'),
            projectId,
            section: 'scenes',
            name: fileName,
            path: w.path ?? fileName,
            type: 'max',
            sizeBytes: Math.max(1, w.objectCount) * 256 * 1024,
            modifiedAt: core.now(),
            media: null,
            note: 'Linked from where it is; not copied',
          });
        }
        project.attachedScene = { fileName, path: w.path ?? fileName, maxVersion: w.maxVersion, renderer: w.renderer };
        project.objectCount = w.objectCount;
        w.attachedToProjectId = projectId;
        const status = state.maxStatus[projectId];
        status.selection = { count: 0, names: [] };
        status.busyText = null;
        status.interrupted = false;
        setExplorerAttached(projectId, fileName);
        const session = startSession(projectId);
        store.appendHistory({
          projectId,
          kind: 'session',
          summary: `Attached ${fileName}. A new session started with Recovery Point ${session.recoveryPoint?.fileName}.`,
          person: core.person().name,
        });
        core.touch(projectId, `${fileName} is now the Attached Scene`);
        store.emit(['max', 'projects', 'explorer', 'session', 'recovery', 'history', 'scene'], projectId);
        return core.maxStatusView(projectId);
      }),
    detach: (projectId) =>
      core.reply(() => {
        const project = core.project(projectId);
        refuseWhileApplying(core, projectId, 'detach the scene');
        if (!project.attachedScene) core.fail('invalid-state', `${project.name} has no Attached Scene.`);
        const fileName = project.attachedScene!.fileName;
        const old = core.session(projectId);
        const dropped = old.standingApprovals.length;
        state.sessions = state.sessions.filter((s) => s.projectId !== projectId);
        state.sessions.push({
          id: store.nextId('other', 'session'),
          projectId,
          startedAt: core.now(),
          recoveryPoint: null,
          standingApprovals: [],
          state: 'active',
          recoveryPointId: null,
        });
        const w = attachedWindow(projectId);
        if (w) w.attachedToProjectId = null;
        project.attachedScene = null;
        project.objectCount = null;
        const status = state.maxStatus[projectId];
        status.selection = { count: 0, names: [] };
        status.busyText = null;
        status.interrupted = false;
        status.sceneLock = null;
        setExplorerAttached(projectId, null);
        store.appendHistory({
          projectId,
          kind: 'session',
          summary: `Detached ${fileName}. The session ended; ${plural(dropped, 'Standing Approval')} ${dropped === 1 ? 'was' : 'were'} dropped.`,
          person: core.person().name,
        });
        core.touch(projectId, `${fileName} was detached`);
        store.emit(['max', 'projects', 'explorer', 'session', 'history', 'changes', 'scene'], projectId);
        return core.maxStatusView(projectId);
      }),
    launch: (projectId, explorerItemId) =>
      core.reply(() => {
        core.project(projectId);
        const item = state.explorer.find((e) => e.id === explorerItemId && e.projectId === projectId);
        if (!item) core.fail('not-found', `There is no file ${explorerItemId} in this Project.`);
        if (item!.type !== 'max') core.fail('invalid-input', `${item!.name} is not a 3ds Max scene.`);
        // With 3ds Max closed, opening a scene starts it: its windows come back as they were, connected. An
        // interrupted session stays interrupted until the person resumes it.
        const started = !state.maxRunning;
        if (started) {
          state.maxRunning = true;
          for (const window of state.maxWindows) window.state = 'connected';
          for (const status of Object.values(state.maxStatus)) status.busyText = null;
          const back = state.maxWindows.find((window) => window.fileName === item!.name);
          if (back) {
            store.emit(['max', 'projects', 'changes', 'library'], projectId);
            return publicWindow(back);
          }
        }
        const w: MaxWindow = {
          id: store.nextId('other', 'mw'),
          maxVersion: '3ds Max 2026.3',
          fileName: item!.name,
          path: item!.path,
          state: 'connected',
          inProject: true,
          attachedToProjectId: null,
          openElsewhere: null,
          objectCount: Math.max(1, Math.round(item!.sizeBytes / (256 * 1024))),
          renderer: 'V-Ray 7',
        };
        state.maxWindows.push(w);
        store.emit(started ? ['max', 'projects', 'changes', 'library'] : ['max'], projectId);
        return publicWindow(w);
      }),
  };

  const session: GuardClient['session'] = {
    get: (projectId) =>
      core.reply(() => {
        core.project(projectId);
        return core.session(projectId);
      }),
    revokeStandingApproval: (id) =>
      core.reply(() => {
        const found = state.sessions.find((s) => s.standingApprovals.some((sa) => sa.id === id));
        if (!found) core.fail('not-found', `There is no Standing Approval ${id}.`);
        const s = found!;
        const sa = s.standingApprovals.find((x) => x.id === id)!;
        s.standingApprovals = s.standingApprovals.filter((x) => x.id !== id);
        store.appendHistory({
          projectId: s.projectId,
          kind: 'standing-approval',
          summary: `Revoked the Standing Approval for ${changeKindLabels[sa.kind]} on ${sa.group.name}.`,
          person: core.person().name,
        });
        store.emit(['session', 'history'], s.projectId);
        return s;
      }),
    end: (projectId) =>
      core.reply(() => {
        core.project(projectId);
        const old = core.session(projectId);
        const dropped = old.standingApprovals.length;
        const next: Session = {
          id: store.nextId('other', 'session'),
          projectId,
          startedAt: core.now(),
          recoveryPoint: null,
          standingApprovals: [],
          state: 'active',
          recoveryPointId: null,
        };
        state.sessions = state.sessions.filter((s) => s.projectId !== projectId);
        state.sessions.push(next);
        state.maxStatus[projectId].interrupted = false;
        store.appendHistory({
          projectId,
          kind: 'session',
          summary: `Ended the session. ${dropped === 1 ? '1 Standing Approval was' : `${dropped} Standing Approvals were`} dropped.`,
          person: core.person().name,
        });
        store.emit(['session', 'history', 'max'], projectId);
        return next;
      }),
    resume: (projectId) =>
      core.reply(() => {
        const project = core.requireNotArchived(projectId);
        if (!project.attachedScene) core.fail('invalid-state', `${project.name} has no Attached Scene.`);
        const status = state.maxStatus[projectId];
        if (!status.interrupted) core.fail('invalid-state', `The session on ${project.name} was not interrupted.`);
        core.requireMax(projectId);
        status.interrupted = false;
        const next = startSession(projectId);
        store.appendHistory({
          projectId,
          kind: 'session',
          summary: `Resumed after the interruption: a new session with no Standing Approvals, and Recovery Point ${next.recoveryPoint?.fileName}.`,
          person: core.person().name,
        });
        store.emit(['session', 'history', 'max', 'recovery'], projectId);
        return next;
      }),
  };

  const demo: DemoControls = {
    setMaxConnection: (projectId, connection: MaxInstanceState) =>
      core.reply(() => {
        core.project(projectId);
        const w = attachedWindow(projectId);
        if (!w) core.fail('invalid-state', 'No 3ds Max window is attached to this Project.');
        w!.state = connection;
        state.maxStatus[projectId].busyText = connection === 'busy' ? (state.maxStatus[projectId].busyText ?? BUSY_TEXT) : null;
        if (connection === 'not-responding') interrupt([projectId], '3ds Max stopped responding.');
        store.emit(['max', 'projects', 'changes'], projectId);
        return core.maxStatusView(projectId);
      }),
    setMaxRunning: async (running) => {
      await core.wait(core.latencyMs);
      if (running === state.maxRunning) return;
      state.maxRunning = running;
      if (!running) {
        interrupt(
          state.projects.filter((p) => p.attachedScene).map((p) => p.id),
          '3ds Max closed.',
        );
      } else {
        for (const w of state.maxWindows) w.state = 'connected';
        for (const status of Object.values(state.maxStatus)) status.busyText = null;
      }
      store.emit(['max', 'projects', 'changes', 'library']);
    },
    disturbLockedObject: async (projectId) => {
      await core.wait(core.latencyMs);
      const objects = core.objects(projectId).filter((o) => o.locked);
      const target = objects.find((o) => o.name === 'Podium_Wall_East') ?? objects[0];
      if (!target) core.fail('invalid-state', 'This Project has no locked object to move.');
      const [x, y, z] = (target!.props.Position ?? '0, 0, 0').split(',').map((v) => Number(v.trim()) || 0);
      // Marked in the order of writes, so restoring a Recovery Point taken before it puts the object back.
      core.recordSceneEdit({ projectId, kind: 'write', objectId: target!.id, property: 'Position', before: target!.props.Position ?? '' });
      target!.props.Position = `${x + 5}, ${y}, ${z}`;
      store.emit(['locked-set', 'scene'], projectId);
    },
    setSceneLock: (projectId, on) =>
      core.reply(() => {
        core.project(projectId);
        state.maxStatus[projectId].sceneLock = on ? { person: clone(DEV), workstation: 'WS-02', since: core.now() } : null;
        store.emit(['max'], projectId);
        return core.maxStatusView(projectId);
      }),
  };

  return { max, session, demo };
}
