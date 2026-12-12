// Vectors for "an archived Project accepts no work until it is brought back" in the areas outside submit:
// shots, pictures, film, delivery, proposals and the conversation. Each write is refused project-archived first
// and leaves what it would have written untouched. Ids AV1… (not counted with the area vectors).

import { createGuardUnderTest as createSampleGuard } from '../../../../test-support';
import type { GuardClient } from '../../client';
import { GuardError } from '../../types';

const NOW = new Date('2026-12-09T10:00:00Z');
const fresh = () => createSampleGuard({ latencyMs: 0, applyStepMs: 0, now: () => NOW });

async function code(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof GuardError) return error.code;
    throw error;
  }
  return 'no error';
}

/** Settles every waiting Change of Trifecta Veranza, then archives it. */
async function archivedVeranza(): Promise<GuardClient> {
  const g = fresh();
  for (const c of await g.changes.list('veranza')) {
    if (c.state === 'awaiting-approval') await g.decisions.reject(c.id);
    if (c.state === 'awaiting-verdict') await g.decisions.keep(c.id);
  }
  await g.projects.archive('veranza');
  expect((await g.projects.get('veranza')).archived).toBe(true);
  return g;
}

describe('archived Project: no work in the areas', () => {
  it('AV1 shots: status, client notes, a note resolved, a review asked for are refused project-archived', async () => {
    const g = await archivedVeranza();
    const before = JSON.stringify(await g.shots.list('veranza'));
    const shot = (await g.shots.list('veranza')).find((s) => s.id === 'shot-vz-c03')!;
    expect(await code(g.shots.setStatus(shot.id, 'approved'))).toBe('project-archived');
    expect(await code(g.shots.readNotes('veranza', { text: await g.shots.sampleNotes(), from: 'Client' }))).toBe('project-archived');
    const note = shot.notes[0];
    if (note) expect(await code(g.shots.resolveNote(shot.id, note.id))).toBe('project-archived');
    expect(await code(g.shots.requestReview(shot.id))).toBe('project-archived');
    expect(JSON.stringify(await g.shots.list('veranza'))).toBe(before);
    expect(await g.shots.intake('veranza')).toHaveLength((await fresh().shots.intake('veranza')).length);
  });

  it('AV2 pictures: making one, keeping a Finish as a Concept and sending one to the client are refused project-archived', async () => {
    const g = await archivedVeranza();
    const before = JSON.stringify(await g.pictures.list('veranza'));
    const source = (await g.pictures.sources('veranza'))[0];
    expect(await code(g.pictures.make('veranza', { sourceId: source.id, label: 'concept', prompt: 'Dusk' } as never))).toBe('project-archived');
    expect(await code(g.pictures.relabelAsConcept('pic-vz-08'))).toBe('project-archived');
    const unsent = (await g.pictures.list('veranza')).find((p) => p.label !== 'concept' && !p.sentToClientAt)!;
    expect(await code(g.pictures.sendToClient(unsent.id))).toBe('project-archived');
    expect(JSON.stringify(await g.pictures.list('veranza'))).toBe(before);
  });

  it('AV3 film: opening an app, moving a storyboard shot and sending a clip are refused project-archived', async () => {
    const g = await archivedVeranza();
    const app = (await g.film.apps())[0];
    expect(await code(g.film.open(app.id, 'veranza'))).toBe('project-archived');
    const board = await g.film.storyboard('veranza');
    if (board) expect(await code(g.film.moveStoryboardShot('veranza', board.shots[0].id, 'down'))).toBe('project-archived');
    const clip = (await g.film.clips('veranza')).find((c) => c.label !== 'concept');
    if (clip) expect(await code(g.film.sendClipToClient(clip.id))).toBe('project-archived');
    expect(JSON.stringify(await g.film.storyboard('veranza'))).toBe(JSON.stringify(board));
  });

  it('AV4 delivery: switching a picture, building the pack and sending for review are refused project-archived', async () => {
    const g = await archivedVeranza();
    const pack = await g.delivery.pack('veranza');
    const reviews = (await g.delivery.reviews('veranza')).length;
    const picture = (await g.pictures.list('veranza')).find((p) => p.label !== 'concept')!;
    expect(await code(g.delivery.setIncluded('veranza', picture.id, false))).toBe('project-archived');
    expect(await code(g.delivery.build('veranza', { acknowledgeUnknownSources: true }))).toBe('project-archived');
    expect(await code(g.delivery.sendForReview('veranza', [picture.id]))).toBe('project-archived');
    expect(JSON.stringify(await g.delivery.pack('veranza'))).toBe(JSON.stringify(pack));
    expect(await g.delivery.reviews('veranza')).toHaveLength(reviews);
  });

  it('AV5 proposals: choosing an option and dismissing are refused project-archived; the proposal stays open', async () => {
    const g = await archivedVeranza();
    const proposal = await g.proposals.get('prop-veranza-c03');
    expect(await code(g.proposals.choose(proposal.id, proposal.options[0].id))).toBe('project-archived');
    expect(await code(g.proposals.dismiss(proposal.id))).toBe('project-archived');
    expect((await g.proposals.get(proposal.id)).state).toBe(proposal.state);
  });

  it('AV6 conversation: a message is refused project-archived and nothing is added to the Chat', async () => {
    const g = await archivedVeranza();
    const messages = (await g.conversation.get('veranza')).messages.length;
    expect(await code(g.conversation.send('veranza', { text: 'What is selected in the scene?' }))).toBe('project-archived');
    expect(await code(g.conversation.send('veranza', { text: '', suggestionId: 'veranza-look-selection' }))).toBe('project-archived');
    expect((await g.conversation.get('veranza')).messages).toHaveLength(messages);
  });
});
