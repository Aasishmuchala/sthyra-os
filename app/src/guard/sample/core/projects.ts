// Projects: list, create, bring in from a studio folder, and archive (rule AR).

import type { GuardClient } from '../../client';
import type { Project, SpendSummary } from '../../types';
import { percentOfCap, spendStatus } from '../../money';
import type { Core } from '../kernel';

/** The Project methods the core answers; the projects area adds the rest. */
export type CoreProjectMethods = Omit<GuardClient['projects'], 'update' | 'folders' | 'linkFolder' | 'unlinkFolder' | 'duplicate' | 'desk'>;

function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'project'
  );
}

/** The Changes that stop a Project being archived: waiting for approval, applying, or waiting for Keep or Reverse. */
export function unsettledChanges(core: Core, projectId: string): string[] {
  return core.state.changes
    .filter((c) => c.projectId === projectId && (c.state === 'awaiting-approval' || c.state === 'applying' || c.state === 'awaiting-verdict'))
    .map((c) => c.id);
}

export function createProjects(core: Core): CoreProjectMethods {
  const { state, store } = core;

  function ensureProjectState(project: Project): void {
    state.spendLines[project.id] ??= [];
    state.maxStatus[project.id] ??= {
      projectId: project.id,
      connection: 'not-connected',
      attachedScene: null,
      selection: { count: 0, names: [] },
      busyText: null,
      instances: [],
      maxRunning: state.maxRunning,
      interrupted: false,
      sceneLock: null,
    };
    state.lockedSets[project.id] ??= {
      lastCheckedAt: core.now(),
      lastCheckResult: 'unchanged',
      namedBy: core.person().name,
      unknownLocked: 0,
      unlockedRecently: [],
      proposals: [],
    };
    core.session(project.id);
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
      lastActivityAt: core.now(),
      lastActivityText: activity,
      cover: null,
      archived: false,
      archivedAt: null,
      folderState: 'online',
    };
    state.projects.push(project);
    ensureProjectState(project);
    return project;
  }

  const sorted = () => [...state.projects].sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));

  return {
    list: () => core.reply(() => sorted().map(core.projectView)),
    get: (id) => core.reply(() => core.projectView(core.project(id))),
    spend: (id) =>
      core.reply((): SpendSummary => {
        const p = core.project(id);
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
      core.reply(() => {
        const name = input.name.trim();
        if (!name) core.fail('invalid-input', 'A Project needs a name.');
        if (!Number.isFinite(input.capCents) || input.capCents <= 0) {
          core.fail('invalid-input', 'The monthly cap must be more than $0.');
        }
        const project = newProject(name, input.setting, Math.round(input.capCents), input.folder, 'Project created');
        store.emit(['projects', 'settings']);
        return core.projectView(project);
      }),
    sampleFolders: () => core.reply(() => state.sampleFolders),
    scanFolder: (folder) =>
      core.reply(() => {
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
      core.reply(() => {
        const name = input.name.trim();
        if (!name) core.fail('invalid-input', 'A Project needs a name.');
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
              modifiedAt: core.now(),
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
              proposedAt: core.now(),
            });
          }
        }
        store.emit(['projects', 'settings', 'explorer', 'locked-set']);
        return core.projectView(project);
      }),
    archive: (projectId) =>
      core.reply(() => {
        const project = core.project(projectId);
        if (project.archived) core.fail('invalid-state', `${project.name} is already archived.`);
        const changeIds = unsettledChanges(core, projectId);
        if (changeIds.length > 0) {
          core.fail(
            'invalid-state',
            `${project.name} cannot be archived while ${changeIds.join(', ')} ${changeIds.length === 1 ? 'waits' : 'wait'} for a decision or for Keep or Reverse.`,
            { changeIds },
          );
        }
        project.archived = true;
        project.archivedAt = core.now();
        // Nothing is approved in advance for an archived Project: its session's Standing Approvals are dropped.
        const session = core.session(projectId);
        const dropped = session.standingApprovals.length;
        session.standingApprovals = [];
        store.appendHistory({
          projectId,
          kind: 'project',
          summary: `Archived ${project.name}. Nothing can be asked of it until it is brought back.${dropped ? ` ${dropped === 1 ? '1 Standing Approval was' : `${dropped} Standing Approvals were`} dropped.` : ''}`,
          person: core.person().name,
        });
        core.touch(projectId, 'Archived');
        store.emit(['projects', 'history', 'settings', 'session'], projectId);
        return core.projectView(project);
      }),
    restoreFromArchive: (projectId) =>
      core.reply(() => {
        const project = core.project(projectId);
        if (!project.archived) core.fail('invalid-state', `${project.name} is not archived.`);
        project.archived = false;
        project.archivedAt = null;
        store.appendHistory({
          projectId,
          kind: 'project',
          summary: `Brought ${project.name} back from the archive.`,
          person: core.person().name,
        });
        core.touch(projectId, 'Brought back from the archive');
        store.emit(['projects', 'history', 'settings'], projectId);
        return core.projectView(project);
      }),
  };
}
