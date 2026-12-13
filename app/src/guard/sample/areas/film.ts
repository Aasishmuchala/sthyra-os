// Film (T8), member `film`: the four separate apps, clips, the storyboard and camera path checks.
// A Concept clip is never sent to a client.

import type { FilmMethods } from '../../client';
import type { Clip, FilmApp, PathCheck, Storyboard } from '../../types';
import type { Kernel } from '../kernel';
import { CONCEPT_REASON } from '../data/pictures';
import { makeClock } from '../data/clock';
import { seedClips, seedFilmApps, seedPathChecks, seedStoryboards } from '../data/film';

interface FilmArea {
  apps: FilmApp[];
  clips: Clip[];
  storyboards: Storyboard[];
  pathChecks: Record<string, PathCheck[]>;
}

export function createFilm(k: Kernel): FilmMethods {
  const area = () =>
    k.area<FilmArea>('film', () => {
      const c = makeClock(k.clock());
      return { apps: seedFilmApps(c), clips: seedClips(c), storyboards: seedStoryboards(c), pathChecks: seedPathChecks() };
    });

  const clipOf = (clipId: string): Clip => {
    const clip = area().clips.find((c) => c.id === clipId);
    if (!clip) k.fail('not-found', `There is no clip ${clipId}.`);
    return clip!;
  };

  return {
    apps: () => k.reply(() => area().apps),

    open: (appId, projectId) =>
      k.reply(() => {
        const project = k.requireNotArchived(projectId);
        const app = area().apps.find((a) => a.id === appId);
        if (!app) k.fail('not-found', `There is no separate app ${appId}.`);
        const found = app!;
        if (found.state === 'not-found') k.fail('app-not-found', `${found.name} was not found on this workstation.`);
        found.lastOpenedAt = k.now();
        k.store.appendHistory({ projectId, kind: 'request', summary: `Opened ${found.name} with ${project.name} loaded.`, person: k.person().name });
        k.store.emit(['film', 'history'], projectId);
        return found;
      }),

    clips: (projectId) =>
      k.reply(() => {
        k.project(projectId);
        return area().clips.filter((c) => c.projectId === projectId);
      }),

    sendClipToClient: (clipId) =>
      k.reply(() => {
        const clip = clipOf(clipId);
        k.requireNotArchived(clip.projectId);
        if (clip.label === 'concept') k.fail('concept-not-deliverable', CONCEPT_REASON);
        // Already sent: nothing changes and nothing is written again.
        if (clip.sentToClientAt) return clip;
        clip.sentToClientAt = k.now();
        k.store.appendHistory({
          projectId: clip.projectId,
          kind: 'request',
          summary: `Marked the clip "${clip.title}" as sent to the client. Sample data: nothing left the studio.`,
          person: k.person().name,
        });
        k.store.emit(['film', 'history'], clip.projectId);
        return clip;
      }),

    storyboard: (projectId) =>
      k.reply(() => {
        k.project(projectId);
        return area().storyboards.find((s) => s.projectId === projectId) ?? null;
      }),

    moveStoryboardShot: (projectId, shotId, direction) =>
      k.reply(() => {
        const project = k.requireNotArchived(projectId);
        const board = area().storyboards.find((s) => s.projectId === projectId);
        if (!board) k.fail('not-found', `${project.name} has no storyboard.`);
        const shots = board!.shots;
        const from = shots.findIndex((s) => s.id === shotId);
        if (from < 0) k.fail('not-found', `There is no storyboard shot ${shotId}.`);
        const to = direction === 'up' ? from - 1 : from + 1;
        // At an end nothing changes.
        if (to < 0 || to >= shots.length) return board!;
        const [shot] = shots.splice(from, 1);
        shots.splice(to, 0, shot);
        shots.forEach((s, i) => (s.n = i + 1));
        board!.updatedAt = k.now();
        k.store.emit(['film'], projectId);
        return board!;
      }),

    pathChecks: (projectId) =>
      k.reply(() => {
        k.project(projectId);
        return area().pathChecks[projectId] ?? [];
      }),
  };
}
