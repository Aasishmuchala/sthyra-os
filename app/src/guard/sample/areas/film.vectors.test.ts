// Vectors for the film area (T8): the four separate apps, clips, the storyboard and camera path checks.

import { createGuardUnderTest as createSampleGuard } from '../../../../test-support';
import { GuardError } from '../../types';

const NOW = new Date('2026-12-09T10:00:00Z');
const fresh = () => createSampleGuard({ latencyMs: 0, applyStepMs: 0, now: () => NOW });

async function rejection(promise: Promise<unknown>): Promise<GuardError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(GuardError);
    return error as GuardError;
  }
  throw new Error('expected the call to reject');
}

describe('film area', () => {
  it('lists the four separate apps; MaxFarm and STAFFAGE are not found with their note', async () => {
    const g = fresh();
    const apps = await g.film.apps();
    expect(apps.map((a) => a.id)).toEqual(['render-to-film', 'maxfarm', 'plate', 'staffage']);
    for (const id of ['maxfarm', 'staffage']) {
      const app = apps.find((a) => a.id === id)!;
      expect(app.state).toBe('not-found');
      expect(app.note).toBe('Its code is not yet recovered.');
    }
  });

  it('FM1 open of MaxFarm rejects app-not-found; open of PLATE stamps the time and adds one History entry', async () => {
    const g = fresh();
    const err = await rejection(g.film.open('maxfarm', 'veranza'));
    expect(err.code).toBe('app-not-found');
    expect(err.message).toBe('MaxFarm was not found on this workstation.');
    const before = (await g.history.list('veranza')).length;
    const plate = await g.film.open('plate', 'veranza');
    expect(plate.lastOpenedAt).toBe(NOW.toISOString());
    const history = await g.history.list('veranza');
    expect(history.length).toBe(before + 1);
    expect(history[0].summary).toBe('Opened PLATE with Trifecta Veranza loaded.');
    expect((await g.film.apps()).find((a) => a.id === 'plate')!.lastOpenedAt).toBe(NOW.toISOString());
    expect((await rejection(g.film.open('plate', 'nowhere'))).code).toBe('not-found');
  });

  it('FM2 a Concept clip cannot be sent; a Finish clip is stamped sent', async () => {
    const g = fresh();
    const clips = await g.film.clips('veranza');
    const concept = clips.find((c) => c.label === 'concept')!;
    expect(concept.watermarked).toBe(true);
    expect(concept.canSendToClient).toBe(false);
    expect((await rejection(g.film.sendClipToClient(concept.id))).code).toBe('concept-not-deliverable');
    const finish = clips.find((c) => c.label === 'finish' && !c.sentToClientAt)!;
    const sent = await g.film.sendClipToClient(finish.id);
    expect(sent.sentToClientAt).toBe(NOW.toISOString());
    expect((await rejection(g.film.sendClipToClient('clip-none'))).code).toBe('not-found');
  });

  it('FM3 clips on birchfield are empty', async () => {
    const g = fresh();
    expect(await g.film.clips('birchfield')).toEqual([]);
  });

  it('FM4 moving the second storyboard shot up makes it the first, numbered 1 to n with no gap', async () => {
    const g = fresh();
    const board = (await g.film.storyboard('veranza'))!;
    const second = board.shots[1];
    const moved = await g.film.moveStoryboardShot('veranza', second.id, 'up');
    expect(moved.shots[0].id).toBe(second.id);
    expect(moved.shots.map((s) => s.n)).toEqual(board.shots.map((_, i) => i + 1));
    expect((await g.film.storyboard('veranza'))!.shots[0].id).toBe(second.id);
  });

  it('FM4 a move at either end changes nothing', async () => {
    const g = fresh();
    const board = (await g.film.storyboard('veranza'))!;
    const ids = board.shots.map((s) => s.id);
    const up = await g.film.moveStoryboardShot('veranza', ids[0], 'up');
    expect(up.shots.map((s) => s.id)).toEqual(ids);
    const down = await g.film.moveStoryboardShot('veranza', ids[ids.length - 1], 'down');
    expect(down.shots.map((s) => s.id)).toEqual(ids);
    expect((await rejection(g.film.moveStoryboardShot('veranza', 'sb-none', 'up'))).code).toBe('not-found');
  });

  it('cedar has no clips, no storyboard and no camera path checks; veranza has path checks with findings', async () => {
    const g = fresh();
    expect(await g.film.clips('cedar')).toEqual([]);
    expect(await g.film.storyboard('cedar')).toBeNull();
    expect(await g.film.pathChecks('cedar')).toEqual([]);
    const checks = await g.film.pathChecks('veranza');
    expect(checks.length).toBeGreaterThan(1);
    expect(checks.some((c) => c.findings.length > 0)).toBe(true);
  });
});
