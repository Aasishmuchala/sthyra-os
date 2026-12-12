// Vectors for the shots area (T7): client-notes intake, render review and set consistency.
// Each test name starts with its vector id.

import { createGuardUnderTest as createSampleGuard } from '../../../../test-support';
import { GuardError } from '../../types';

const NOW = new Date('2026-12-09T10:00:00Z');
const fresh = () => createSampleGuard({ latencyMs: 0, applyStepMs: 0, now: () => NOW });

type Guard = ReturnType<typeof fresh>;

async function rejection(promise: Promise<unknown>): Promise<GuardError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(GuardError);
    return error as GuardError;
  }
  throw new Error('expected the call to reject');
}

async function shotOf(g: Guard, projectId: string, camera: string) {
  const shot = (await g.shots.list(projectId)).find((s) => s.camera === camera);
  if (!shot) throw new Error(`no shot ${camera} on ${projectId}`);
  return shot;
}

async function readSample(g: Guard) {
  const text = await g.shots.sampleNotes();
  return g.shots.readNotes('veranza', { text, from: 'Trifecta design team' });
}

describe('shots area', () => {
  it('NT1 the sample notes read as six items, with one Locked Set conflict, and nothing in the scene changes', async () => {
    const g = fresh();
    const changesBefore = await g.changes.list('veranza');
    const requestsBefore = (await g.history.list('veranza')).filter((e) => e.kind === 'request').length;

    const intake = await readSample(g);

    expect(intake.readInFull).toBe(true);
    expect(intake.items).toHaveLength(6);
    expect(intake.items.map((i) => i.camera)).toEqual(['C01', 'C03', 'C04', 'C07', null, 'C02']);
    expect(intake.items.map((i) => i.workKind)).toEqual(['material', 'modelling', 'landscape', 'lighting', 'modelling', 'lighting']);
    const conflicts = intake.items.filter((i) => i.conflict !== null);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].camera).toBe('C03');
    expect(conflicts[0].conflict?.with).toBe('locked-set');
    expect(conflicts[0].conflict?.text).toContain('Podium_Wall_East');
    expect(intake.items.every((i) => i.state === 'proposed')).toBe(true);

    expect(await g.changes.list('veranza')).toEqual(changesBefore);
    const requestsAfter = (await g.history.list('veranza')).filter((e) => e.kind === 'request').length;
    expect(requestsAfter).toBe(requestsBefore + 1);
    expect((await g.shots.intake('veranza'))[0].id).toBe(intake.id);
  });

  it('NT2 accepting the C03 item adds an open note to C03 that carries the Locked Set conflict', async () => {
    const g = fresh();
    const intake = await readSample(g);
    const before = await shotOf(g, 'veranza', 'C03');
    const item = intake.items.find((i) => i.camera === 'C03')!;

    const after = await g.shots.acceptItem(intake.id, item.id);

    expect(after.items.find((i) => i.id === item.id)?.state).toBe('accepted');
    const shot = await shotOf(g, 'veranza', 'C03');
    const open = (s: typeof shot) => s.notes.filter((n) => n.state === 'open');
    expect(open(shot)).toHaveLength(open(before).length + 1);
    const added = shot.notes.find((n) => !before.notes.some((b) => b.id === n.id))!;
    expect(added.state).toBe('open');
    expect(added.text).toBe(item.text);
    expect(added.from).toBe('Trifecta design team');
    expect(added.conflict?.with).toBe('locked-set');
  });

  it('NT3 an item with no camera cannot be accepted until a camera is chosen; then it goes onto that camera', async () => {
    const g = fresh();
    const intake = await readSample(g);
    const item = intake.items.find((i) => i.camera === null)!;

    const error = await rejection(g.shots.acceptItem(intake.id, item.id));
    expect(error.code).toBe('invalid-input');
    expect(error.message).toBe('Choose a camera first.');

    const before = await shotOf(g, 'veranza', 'C05');
    const assigned = await g.shots.assignCamera(intake.id, item.id, 'C05');
    expect(assigned.items.find((i) => i.id === item.id)?.camera).toBe('C05');
    await g.shots.acceptItem(intake.id, item.id);
    const after = await shotOf(g, 'veranza', 'C05');
    expect(after.notes).toHaveLength(before.notes.length + 1);
    expect(after.notes.some((n) => n.text === item.text && n.state === 'open')).toBe(true);
  });

  it('NT4 skipping an item changes no Shot', async () => {
    const g = fresh();
    const intake = await readSample(g);
    const before = await g.shots.list('veranza');

    const after = await g.shots.skipItem(intake.id, intake.items[0].id);

    expect(after.items[0].state).toBe('skipped');
    expect(await g.shots.list('veranza')).toEqual(before);
    const error = await rejection(g.shots.acceptItem(intake.id, intake.items[0].id));
    expect(error.code).toBe('invalid-state');
  });

  it('NT5 other text is read one item per non-empty line, camera taken from the line, not in full', async () => {
    const g = fresh();
    const intake = await g.shots.readNotes('veranza', { text: 'C09 brighter\n\nmore plants', from: 'Client' });
    expect(intake.readInFull).toBe(false);
    expect(intake.items).toHaveLength(2);
    expect(intake.items.map((i) => i.camera)).toEqual(['C09', null]);
    expect(intake.items.every((i) => i.workKind === 'other' && i.conflict === null)).toBe(true);

    const spoken = await g.shots.readNotes('veranza', { text: 'Camera 4: warmer please', from: 'Client' });
    expect(spoken.items[0].camera).toBe('C04');
  });

  it('RV1 a review is refused on an NDA Project, and on veranza it returns notes without touching the Shot', async () => {
    const g = fresh();
    const bf = await shotOf(g, 'birchfield', 'C01');
    const error = await rejection(g.shots.requestReview(bf.id));
    expect(error.code).toBe('nda');
    expect(error.message).toBe('On an NDA Project pictures are withheld from the AI, so a render review cannot run.');
    expect(await g.shots.review(bf.id)).toBeNull();

    const vz = await shotOf(g, 'veranza', 'C03');
    const review = await g.shots.requestReview(vz.id);
    expect(review.shotId).toBe(vz.id);
    expect(review.notes.length).toBeGreaterThan(0);
    expect(review.notes.every((n) => n.state === 'open')).toBe(true);
    expect(review.against.references.length).toBeGreaterThan(0);
    expect((await shotOf(g, 'veranza', 'C03')).status).toBe(vz.status);
    expect((await g.shots.review(vz.id))?.id).toBe(review.id);
  });

  it('RV2 setting one review note changes only that note', async () => {
    const g = fresh();
    const vz = await shotOf(g, 'veranza', 'C03');
    const review = await g.shots.requestReview(vz.id);
    const [first, ...rest] = review.notes;

    const after = await g.shots.setReviewNoteState(review.id, first.id, 'agreed');

    expect(after.notes[0].state).toBe('agreed');
    expect(after.notes.slice(1)).toEqual(rest);
    const dismissed = await g.shots.setReviewNoteState(review.id, first.id, 'dismissed');
    expect(dismissed.notes[0].state).toBe('dismissed');
  });

  it('CS1 consistency has one entry per Shot with at least one outlier, and works on an NDA Project', async () => {
    const g = fresh();
    const shots = await g.shots.list('veranza');
    const set = await g.shots.consistency('veranza');
    expect(set.cameras.map((c) => c.camera).sort()).toEqual(shots.map((s) => s.camera).sort());
    expect(set.cameras.some((c) => c.outliers.length > 0)).toBe(true);

    const nda = await g.shots.consistency('birchfield');
    expect(nda.cameras.length).toBe((await g.shots.list('birchfield')).length);
  });
});
