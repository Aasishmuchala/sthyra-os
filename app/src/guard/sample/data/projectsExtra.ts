// Project settings (T14): each Project's linked folders and what Sthyra Desk says about it.
// Desk is read only: nothing here is ever written back to it.

import type { DeskView, ProjectFolder } from '../../types';
import type { Clock } from './clock';

/** The external drive that is unplugged on this workstation (the Library's own offline folder is on it too). */
export const OFFLINE_DRIVE = 'E:';

/** Where a path lives, read from its drive. */
export function storageOf(path: string): ProjectFolder['storage'] {
  if (path.startsWith('\\\\') || /^P:/i.test(path)) return 'nas';
  if (/^[E-H]:/i.test(path)) return 'external-drive';
  return 'workstation';
}

export function folderOf(path: string, label?: string): ProjectFolder {
  const storage = storageOf(path);
  const offline = path.toUpperCase().startsWith(OFFLINE_DRIVE);
  return {
    path,
    label: label ?? path.split('\\').filter(Boolean).pop() ?? path,
    storage,
    state: offline ? 'drive-offline' : 'online',
  };
}

export function seedProjectFolders(): Record<string, ProjectFolder[]> {
  return {
    veranza: [
      folderOf('P:\\Projects\\2026\\Trifecta Veranza', 'Project folder'),
      folderOf('\\\\studio-nas\\library\\materials', 'Studio materials'),
      folderOf('E:\\Veranza\\Site photos', 'Site photos'),
    ],
    alder: [folderOf('P:\\Projects\\2026\\Alder Court', 'Project folder'), folderOf('\\\\studio-nas\\library\\materials', 'Studio materials')],
    birchfield: [folderOf('P:\\Projects\\2026\\Birchfield House', 'Project folder')],
    cedar: [folderOf('P:\\Projects\\2026\\Cedar Row', 'Project folder')],
  };
}

/** Folders a person can link on sample data, since there is no real folder picker yet. */
export const LINKABLE_PROJECT_FOLDERS: string[] = [
  'P:\\References\\Waterfront studies',
  '\\\\studio-nas\\library\\assets-2026',
  'D:\\Sthyra\\Library',
  'E:\\Archive\\Textures 2019',
];

/** Desk, as last read. A Project missing here is not linked to Desk. */
export function seedDesk(c: Clock): Record<string, Omit<DeskView, 'linked'>> {
  return {
    veranza: {
      deskProjectName: 'Trifecta Veranza, towers A and B',
      readAt: c.min(9),
      deadlines: [
        { id: 'dl-vz-1', title: 'Planning submission images', dueAt: c.d(6), state: 'done' },
        { id: 'dl-vz-2', title: 'Marketing film storyboard', dueAt: c.d(1), state: 'late' },
        { id: 'dl-vz-3', title: 'Client review of the day images', dueAt: c.d(-2), state: 'due-soon' },
        { id: 'dl-vz-4', title: 'Dusk set to the client', dueAt: c.d(-9), state: 'ahead' },
      ],
      tasks: [
        { id: 'tk-vz-1', title: 'Cool the travertine on camera C01', assignee: 'Meera', state: 'doing', dueAt: c.d(-1) },
        { id: 'tk-vz-2', title: 'Podium planting, second pass', assignee: 'Dev', state: 'to-do', dueAt: c.d(-3) },
        { id: 'tk-vz-3', title: 'Lobby lighting at night', assignee: 'Anika', state: 'to-do', dueAt: c.d(-5) },
        { id: 'tk-vz-4', title: 'Storyboard for the waterfront film', assignee: 'Meera', state: 'done', dueAt: null },
      ],
    },
    alder: {
      deskProjectName: 'Alder Court, block B',
      readAt: c.h(1),
      deadlines: [
        { id: 'dl-al-1', title: 'Soffit options to the client', dueAt: c.d(-1), state: 'due-soon' },
        { id: 'dl-al-2', title: 'Final stills', dueAt: c.d(-14), state: 'ahead' },
      ],
      tasks: [
        { id: 'tk-al-1', title: 'Oak soffit, Keep or Reverse', assignee: 'Meera', state: 'doing', dueAt: c.d(-1) },
        { id: 'tk-al-2', title: 'Night view of the pool', assignee: 'Anika', state: 'to-do', dueAt: null },
      ],
    },
    birchfield: {
      deskProjectName: 'Birchfield House clubhouse',
      readAt: c.h(3),
      deadlines: [
        { id: 'dl-bf-1', title: 'Dusk view to the client', dueAt: c.d(1), state: 'done' },
        { id: 'dl-bf-2', title: 'Terrace views', dueAt: c.d(-6), state: 'ahead' },
      ],
      tasks: [{ id: 'tk-bf-1', title: 'Terrace camera C03, new render', assignee: 'Dev', state: 'to-do', dueAt: c.d(-4) }],
    },
  };
}
