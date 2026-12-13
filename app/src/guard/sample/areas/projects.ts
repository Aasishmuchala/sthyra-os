// Projects (T14), on member `projects`: rename, the setting both ways, the cap, linked folders, duplicate, and Desk.
// Archive and bring back are core rules (core/projects.ts). Desk is read only: nothing here writes to it.

import type { ProjectsAreaMethods } from '../../client';
import type { DeskView, Project, ProjectFolder, ProjectSetting, StandingRule } from '../../types';
import { settingLabels } from '../../labels';
import type { Kernel } from '../kernel';
import { makeClock } from '../data/clock';
import { folderOf, seedDesk, seedProjectFolders } from '../data/projectsExtra';

interface ProjectsArea {
  folders: Record<string, ProjectFolder[]>;
  desk: Record<string, Omit<DeskView, 'linked'>>;
}

export function createProjects(k: Kernel): ProjectsAreaMethods {
  const area = () =>
    k.area<ProjectsArea>('projects', () => ({ folders: seedProjectFolders(), desk: seedDesk(makeClock(k.clock())) }));

  const foldersOf = (project: Project): ProjectFolder[] => {
    const all = area().folders;
    all[project.id] ??= [folderOf(project.folder, 'Project folder')];
    return all[project.id];
  };

  /** The Project card says offline when any of its linked folders is on a drive that is not there. */
  const syncFolderState = (project: Project) => {
    project.folderState = foldersOf(project).some((f) => f.state === 'drive-offline') ? 'offline' : 'online';
  };

  // The cards read `folderState` straight from the Project, so it follows the seeded links from the start.
  for (const project of k.state.projects) syncFolderState(project);

  /** Quotes that would send something out through a Connector an NDA Project may not use. */
  const quotesBlockedOnNda = (projectId: string): string[] =>
    k.state.quotes
      .filter((q) => q.projectId === projectId && q.state === 'awaiting')
      .filter((q) => {
        const connector = k.state.connectors.find((c) => c.id === q.connectorId);
        // Declined when the Connector is unavailable on NDA or the step sends a picture out: either way it could never run.
        return !connector || !connector.availableOnNda || k.quoteSendsPictureOut(q.id);
      })
      .map((q) => q.id);

  return {
    update: async (projectId, input) => {
      const toDecline = await k.reply(() => {
        const project = k.project(projectId);
        const name = input.name === undefined ? undefined : input.name.trim();
        if (name !== undefined && !name) k.fail('invalid-input', 'A Project needs a name.');
        if (input.capCents !== undefined && (!Number.isInteger(input.capCents) || input.capCents <= 0)) {
          k.fail('invalid-input', 'The monthly cap must be a whole number of cents above $0.');
        }
        const setting: ProjectSetting | undefined = input.setting;
        if (setting !== undefined && setting !== 'nda' && setting !== 'cloud-allowed') {
          k.fail('invalid-input', 'A Project is either Cloud Allowed or NDA.');
        }
        const settingChanges = setting !== undefined && setting !== project.setting;
        // What may leave the studio is an outward-facing decision: only the boolean true confirms it.
        if (settingChanges && input.confirmSettingChange !== true) {
          k.fail('confirmation-needed', `Changing ${project.name} to ${settingLabels[setting!]} needs your confirmation.`);
        }

        const person = k.person().name;
        let declined: string[] = [];
        if (name !== undefined && name !== project.name) {
          const before = project.name;
          project.name = name;
          k.store.appendHistory({ projectId, kind: 'project', summary: `Renamed ${before} to ${name}.`, person });
        }
        if (input.capCents !== undefined && input.capCents !== project.capCents) {
          project.capCents = input.capCents;
          k.store.appendHistory({
            projectId,
            kind: 'project',
            summary: `Set the monthly cap of ${project.name} to $${(input.capCents / 100).toFixed(2)}.`,
            person,
          });
        }
        if (settingChanges) {
          project.setting = setting!;
          if (setting === 'nda') {
            declined = quotesBlockedOnNda(projectId);
            const quotes = declined.length === 0 ? 'No Quote was waiting.' : `${declined.length} waiting ${declined.length === 1 ? 'Quote is' : 'Quotes are'} declined.`;
            k.store.appendHistory({
              projectId,
              kind: 'project',
              summary: `${project.name} is now NDA. Pictures stop leaving the studio. ${quotes}`,
              person,
            });
          } else {
            k.store.appendHistory({
              projectId,
              kind: 'project',
              summary: `${project.name} is now Cloud Allowed. Scene data, drawings and renders may be sent to outside AI services.`,
              person,
            });
          }
          k.touch(projectId, `Setting changed to ${settingLabels[setting!]}`);
        }
        k.store.emit(['projects', 'history', 'settings', 'conversation', 'hub'], projectId);
        return declined;
      });
      // Through the Guard's own decline, so anything waiting on those Quotes (a Workflow run) hears of it.
      for (const quoteId of toDecline) {
        try {
          await k.guard().decisions.declineQuote(quoteId);
        } catch {
          // Already decided by a person in the meantime: nothing to decline.
        }
      }
      return k.guard().projects.get(projectId);
    },

    folders: (projectId) => k.reply(() => foldersOf(k.project(projectId))),

    linkFolder: (projectId, path) =>
      k.reply(() => {
        const project = k.project(projectId);
        const clean = path.trim();
        if (!clean) k.fail('invalid-input', 'Choose a folder to link.');
        const list = foldersOf(project);
        if (list.some((f) => f.path.toLowerCase() === clean.toLowerCase())) k.fail('invalid-state', `${clean} is already linked to ${project.name}.`);
        const folder = folderOf(clean);
        list.push(folder);
        syncFolderState(project);
        k.store.appendHistory({
          projectId,
          kind: 'project',
          summary: `Linked ${clean} to ${project.name}. Nothing was copied.`,
          person: k.person().name,
        });
        k.store.emit(['projects', 'history'], projectId);
        return list;
      }),

    unlinkFolder: (projectId, path) =>
      k.reply(() => {
        const project = k.project(projectId);
        const list = foldersOf(project);
        const index = list.findIndex((f) => f.path.toLowerCase() === path.trim().toLowerCase());
        if (index < 0) k.fail('not-found', `${path} is not linked to ${project.name}.`);
        if (list[index].path.toLowerCase() === project.folder.toLowerCase()) {
          k.fail('invalid-state', `${list[index].path} is the Project's own folder. It stays linked.`);
        }
        const [removed] = list.splice(index, 1);
        syncFolderState(project);
        k.store.appendHistory({
          projectId,
          kind: 'project',
          summary: `Unlinked ${removed.path} from ${project.name}. No file was removed.`,
          person: k.person().name,
        });
        k.store.emit(['projects', 'history'], projectId);
        return list;
      }),

    duplicate: async (projectId, name) => {
      const source = await k.reply(() => {
        const project = k.project(projectId);
        if (!name.trim()) k.fail('invalid-input', 'The copy needs a name.');
        return project;
      });
      const created = await k.guard().projects.create({
        name: name.trim(),
        setting: source.setting,
        capCents: source.capCents,
        folder: source.folder,
      });
      await k.reply(() => {
        const copy = k.project(created.id);
        // Settings, the confirmed Standing Rules and the folder links. No scene, no spend, no Changes, no file.
        const rules: StandingRule[] = k.state.rules
          .filter((r) => r.projectId === projectId && r.state === 'confirmed')
          .map((r) => ({ ...r, id: k.store.nextId('other', 'rule'), projectId: copy.id }));
        k.state.rules.push(...rules);
        area().folders[copy.id] = foldersOf(k.project(projectId)).map((f) => ({ ...f }));
        syncFolderState(copy);
        // Desk is not copied: a new Project is linked to Desk from Desk.
        k.store.appendHistory({ projectId: copy.id, kind: 'project', summary: `Duplicated from ${source.name}.`, person: k.person().name });
        k.touch(copy.id, `Duplicated from ${source.name}`);
        k.store.emit(['projects', 'rules', 'history'], copy.id);
      });
      return k.guard().projects.get(created.id);
    },

    desk: (projectId) =>
      k.reply((): DeskView => {
        k.project(projectId);
        const known = area().desk[projectId];
        if (!known) return { linked: false, deskProjectName: null, readAt: k.now(), deadlines: [], tasks: [] };
        return { linked: true, ...known };
      }),
  };
}
