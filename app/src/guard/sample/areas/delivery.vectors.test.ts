// Vectors for the delivery area (T14): the pack, its Licence Note report, building it, and client review.
// Correctness-critical: a Concept never reaches a client, and "source unknown" is never built over silently.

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

const CONCEPT_REASON = 'A Concept can never be delivered to a client.';

describe('delivery area', () => {
  it('DL1 every Concept in the veranza pack is excluded with the reason, and cannot be switched in', async () => {
    const g = fresh();
    const pack = await g.delivery.pack('veranza');
    const concepts = pack.finals.filter((f) => f.label === 'concept');
    expect(concepts.length).toBeGreaterThan(0);
    for (const c of concepts) {
      expect(c.included).toBe(false);
      expect(c.excludedReason).toBe(CONCEPT_REASON);
    }
    expect(pack.finals.filter((f) => f.label !== 'concept').every((f) => f.included)).toBe(true);
    const e = await rejection(g.delivery.setIncluded('veranza', concepts[0].pictureId, true));
    expect(e.code).toBe('concept-not-deliverable');
    expect((await g.delivery.pack('veranza')).finals.find((f) => f.pictureId === concepts[0].pictureId)?.included).toBe(false);
    // The report has one row per Library item the Project uses, and flags the incomplete ones.
    expect(pack.licenceReport.some((r) => r.flag === 'source-unknown')).toBe(true);
    expect(pack.licenceReport.some((r) => r.flag === 'generated-asset')).toBe(true);
    expect(pack.historyEntries).toBe((await g.history.list('veranza')).length);
    expect(pack.sceneFiles.some((f) => f.state === 'missing')).toBe(true);
    expect(pack.sceneFiles.some((f) => f.state === 'drive-offline')).toBe(true);
  });

  it('DL2 build with a source-unknown row is refused naming it; acknowledged, it builds into a folder with a delivery entry', async () => {
    const g = fresh();
    const pack = await g.delivery.pack('veranza');
    const unknown = pack.licenceReport.filter((r) => r.flag === 'source-unknown').map((r) => r.name);
    const e = await rejection(g.delivery.build('veranza'));
    expect(e.code).toBe('unknown-sources-in-pack');
    expect(e.details?.names).toEqual(unknown);
    expect((await g.delivery.pack('veranza')).folder).toBeNull();
    // Anything other than the boolean true is not an acknowledgement.
    expect((await rejection(g.delivery.build('veranza', { acknowledgeUnknownSources: 1 as unknown as boolean }))).code).toBe(
      'unknown-sources-in-pack',
    );

    const built = await g.delivery.build('veranza', { acknowledgeUnknownSources: true });
    expect(built.folder).toBe('P:\\Projects\\2026\\Trifecta Veranza\\_delivery\\2026-12-09');
    expect(built.builtAt).toBe(NOW.toISOString());
    expect(built.licenceReport.filter((r) => r.flag === 'source-unknown').map((r) => r.name)).toEqual(unknown);
    const history = await g.history.list('veranza');
    expect(history[0].kind).toBe('delivery');
    expect(history[0].summary).toContain(built.folder!);
  });

  it('DL3 a second build the same day writes into a different folder', async () => {
    const g = fresh();
    const first = await g.delivery.build('veranza', { acknowledgeUnknownSources: true });
    const second = await g.delivery.build('veranza', { acknowledgeUnknownSources: true });
    const third = await g.delivery.build('veranza', { acknowledgeUnknownSources: true });
    expect(second.folder).not.toBe(first.folder);
    expect(second.folder).toBe(`${first.folder}_2`);
    expect(third.folder).toBe(`${first.folder}_3`);
  });

  it('DL4 a review with a Concept is refused and stamps nothing; two Finishes are sent and stamped', async () => {
    const g = fresh();
    const pictures = await g.pictures.list('veranza');
    const finishes = pictures.filter((p) => p.label === 'finish' && !p.sentToClientAt);
    const concept = pictures.find((p) => p.label === 'concept')!;
    const reviewsBefore = (await g.delivery.reviews('veranza')).length;

    const e = await rejection(g.delivery.sendForReview('veranza', [finishes[0].id, concept.id]));
    expect(e.code).toBe('concept-not-deliverable');
    expect((await g.pictures.list('veranza')).find((p) => p.id === finishes[0].id)?.sentToClientAt).toBeNull();
    expect(await g.delivery.reviews('veranza')).toHaveLength(reviewsBefore);

    const handoff = await g.delivery.sendForReview('veranza', [finishes[0].id, finishes[1].id]);
    expect(handoff.pictureTitles).toEqual([finishes[0].title, finishes[1].title]);
    expect(handoff.state).toBe('sent');
    const after = await g.pictures.list('veranza');
    expect(after.find((p) => p.id === finishes[0].id)?.sentToClientAt).toBe(NOW.toISOString());
    expect(after.find((p) => p.id === finishes[1].id)?.sentToClientAt).toBe(NOW.toISOString());
    const reviews = await g.delivery.reviews('veranza');
    expect(reviews).toHaveLength(reviewsBefore + 1);
    expect(reviews[0].id).toBe(handoff.id);
    expect((await g.history.list('veranza'))[0].kind).toBe('delivery');
    expect((await rejection(g.delivery.sendForReview('veranza', []))).code).toBe('invalid-input');
    expect((await rejection(g.delivery.sendForReview('veranza', ['pic-nowhere']))).code).toBe('not-found');
    // A picture of another Project is not in this one.
    expect((await rejection(g.delivery.sendForReview('veranza', ['pic-al-04']))).code).toBe('not-found');
  });

  it('DL5 a Finish switched off is not in the next build', async () => {
    const g = fresh();
    const pack = await g.delivery.pack('veranza');
    const finish = pack.finals.find((f) => f.label === 'finish')!;
    const off = await g.delivery.setIncluded('veranza', finish.pictureId, false);
    expect(off.finals.find((f) => f.pictureId === finish.pictureId)?.included).toBe(false);
    const built = await g.delivery.build('veranza', { acknowledgeUnknownSources: true });
    expect(built.finals.filter((f) => f.included).map((f) => f.pictureId)).not.toContain(finish.pictureId);
    const history = await g.history.list('veranza');
    expect(history[0].summary).not.toContain(finish.title);
    const on = await g.delivery.setIncluded('veranza', finish.pictureId, true);
    expect(on.finals.find((f) => f.pictureId === finish.pictureId)?.included).toBe(true);
    expect((await rejection(g.delivery.setIncluded('veranza', 'pic-al-04', false))).code).toBe('not-found');
  });

  it('DL6 cedar resolves with empty finals and an empty report', async () => {
    const g = fresh();
    const pack = await g.delivery.pack('cedar');
    expect(pack.finals).toEqual([]);
    expect(pack.licenceReport).toEqual([]);
    expect(pack.folder).toBeNull();
    expect(await g.delivery.reviews('cedar')).toEqual([]);
    expect((await rejection(g.delivery.pack('nowhere'))).code).toBe('not-found');
    // Nothing unknown, so no acknowledgement is needed.
    const built = await g.delivery.build('cedar');
    expect(built.folder).toBe('P:\\Projects\\2026\\Cedar Row\\_delivery\\2026-12-09');
  });

  it('DL7 a Finish relabelled as a Concept after the pack was opened is excluded from the next build even though it was switched in', async () => {
    const g = fresh();
    const pack = await g.delivery.pack('veranza');
    const finish = pack.finals.find((f) => f.pictureId === 'pic-vz-08')!;
    expect(finish.label).toBe('finish');
    await g.delivery.setIncluded('veranza', finish.pictureId, true);
    await g.pictures.relabelAsConcept(finish.pictureId);
    const built = await g.delivery.build('veranza', { acknowledgeUnknownSources: true });
    const row = built.finals.find((f) => f.pictureId === finish.pictureId)!;
    expect(row.label).toBe('concept');
    expect(row.included).toBe(false);
    expect(row.excludedReason).toBe(CONCEPT_REASON);
    expect(built.finals.filter((f) => f.included).every((f) => f.label !== 'concept')).toBe(true);
    expect((await rejection(g.delivery.setIncluded('veranza', finish.pictureId, true))).code).toBe('concept-not-deliverable');
  });

  it('DL8 build on an archived Project is refused project-archived, writes no folder and does not bring it back', async () => {
    // Was "still works": an archived Project accepts no work until it is brought back, and writing the pack is work.
    const g = fresh();
    await g.decisions.reject('chg-0147');
    await g.projects.archive('veranza');
    const e = await rejection(g.delivery.build('veranza', { acknowledgeUnknownSources: true }));
    expect(e.code).toBe('project-archived');
    expect((await g.delivery.pack('veranza')).folder).toBeNull();
    const project = await g.projects.get('veranza');
    expect(project.archived).toBe(true);
  });

  it('DL9 the acknowledgement for one build is not remembered for the next', async () => {
    const g = fresh();
    await g.delivery.build('veranza', { acknowledgeUnknownSources: true });
    const e = await rejection(g.delivery.build('veranza'));
    expect(e.code).toBe('unknown-sources-in-pack');
    const e2 = await rejection(g.delivery.build('veranza', { acknowledgeUnknownSources: false }));
    expect(e2.code).toBe('unknown-sources-in-pack');
  });
});
