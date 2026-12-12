// Vectors for the pictures area (T8): making a Finish or a Concept, and keeping a flagged Finish as a Concept.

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

async function sourceOf(g: Guard, kind: 'render' | 'viewport-grab', projectId = 'veranza') {
  const sources = await g.pictures.sources(projectId);
  const found = sources.find((s) => s.kind === kind);
  if (!found) throw new Error(`no ${kind} source on ${projectId}`);
  return found;
}

async function quoteCount(g: Guard, projectId = 'veranza') {
  return Object.keys((await g.conversation.get(projectId)).quotes).length;
}

describe('pictures area', () => {
  it('seeds five renders and two viewport grabs on veranza, and none on cedar', async () => {
    const g = fresh();
    const sources = await g.pictures.sources('veranza');
    expect(sources.filter((s) => s.kind === 'render')).toHaveLength(5);
    expect(sources.filter((s) => s.kind === 'viewport-grab')).toHaveLength(2);
    expect(await g.pictures.sources('cedar')).toEqual([]);
    expect((await rejection(g.pictures.sources('nowhere'))).code).toBe('not-found');
  });

  it('PX1 a Finish from a viewport grab is refused finish-needs-render and makes no Quote', async () => {
    const g = fresh();
    const grab = await sourceOf(g, 'viewport-grab');
    const before = await quoteCount(g);
    const out = await g.pictures.make('veranza', { sourceId: grab.id, label: 'finish', instruction: 'Warm dusk light.', connectorId: 'higgsfield' });
    expect(out.status).toBe('refused');
    if (out.status !== 'refused') return;
    expect(out.refusal.code).toBe('finish-needs-render');
    expect(out.refusal.reason).toBe('A Finish starts from a real render. A picture made from a viewport grab is a Concept.');
    expect(await quoteCount(g)).toBe(before);
    const history = await g.history.list('veranza');
    expect(history[0].kind).toBe('refusal');
  });

  it('PX2 a Concept from a grab on veranza is quoted at 45 cents and, accepted, is a watermarked Concept that cannot be sent', async () => {
    const g = fresh();
    const grab = await sourceOf(g, 'viewport-grab');
    const before = (await g.pictures.list('veranza')).length;
    const out = await g.pictures.make('veranza', {
      sourceId: grab.id,
      label: 'concept',
      instruction: 'A pencil sketch of the arrival court.',
      connectorId: 'higgsfield',
    });
    expect(out.status).toBe('quoted');
    if (out.status !== 'quoted') return;
    const quote = (await g.conversation.get('veranza')).quotes[out.quoteId];
    expect(quote.amountCents).toBe(45);
    expect((await g.pictures.list('veranza')).length).toBe(before);
    await g.decisions.acceptQuote(out.quoteId);
    const after = await g.pictures.list('veranza');
    expect(after.length).toBe(before + 1);
    const made = after.find((p) => p.madeNote.instruction === 'A pencil sketch of the arrival court.')!;
    expect(made.label).toBe('concept');
    expect(made.watermarked).toBe(true);
    expect(made.canSendToClient).toBe(false);
    expect(made.madeNote.costCents).toBe(45);
  });

  it('PX2 a Finish from a render is quoted at 60 cents', async () => {
    const g = fresh();
    const render = await sourceOf(g, 'render');
    const out = await g.pictures.make('veranza', { sourceId: render.id, label: 'finish', instruction: 'Dusk relight.', connectorId: 'higgsfield' });
    if (out.status !== 'quoted') throw new Error('expected quoted');
    expect((await g.conversation.get('veranza')).quotes[out.quoteId].amountCents).toBe(60);
  });

  it('PX3 make on birchfield is refused nda', async () => {
    const g = fresh();
    const render = await sourceOf(g, 'render', 'birchfield');
    const out = await g.pictures.make('birchfield', {
      sourceId: render.id,
      label: 'finish',
      instruction: 'Dusk relight.',
      connectorId: 'higgsfield',
    });
    expect(out.status).toBe('refused');
    if (out.status === 'refused') expect(out.refusal.code).toBe('nda');
  });

  it('PX4 make through runway, signed out, is refused connector-unavailable', async () => {
    const g = fresh();
    const render = await sourceOf(g, 'render');
    const out = await g.pictures.make('veranza', { sourceId: render.id, label: 'finish', instruction: 'Dusk relight.', connectorId: 'runway' });
    expect(out.status).toBe('refused');
    if (out.status === 'refused') expect(out.refusal.code).toBe('connector-unavailable');
  });

  it('PX5 a Finish from the flagged source carries a preservationFlag; kept as a Concept it is watermarked and cannot be sent', async () => {
    const g = fresh();
    const flagged = (await g.pictures.sources('veranza')).find((s) => s.fileName === 'C04_Day_v14.exr')!;
    const out = await g.pictures.make('veranza', { sourceId: flagged.id, label: 'finish', instruction: 'Dawn mist.', connectorId: 'higgsfield' });
    if (out.status !== 'quoted') throw new Error('expected quoted');
    await g.decisions.acceptQuote(out.quoteId);
    const made = (await g.pictures.list('veranza')).find((p) => p.madeNote.instruction === 'Dawn mist.')!;
    expect(made.label).toBe('finish');
    expect(made.preservationFlag).toBeTruthy();
    const historyBefore = (await g.history.list('veranza')).length;
    const concept = await g.pictures.relabelAsConcept(made.id);
    expect(concept.label).toBe('concept');
    expect(concept.watermarked).toBe(true);
    expect(concept.canSendToClient).toBe(false);
    expect((await g.history.list('veranza')).length).toBe(historyBefore + 1);
    expect((await rejection(g.pictures.sendToClient(made.id))).code).toBe('concept-not-deliverable');
  });

  it('PX5 a Finish from an unflagged source has no preservationFlag', async () => {
    const g = fresh();
    const plain = (await g.pictures.sources('veranza')).find((s) => s.kind === 'render' && s.fileName !== 'C04_Day_v14.exr')!;
    const out = await g.pictures.make('veranza', { sourceId: plain.id, label: 'finish', instruction: 'Plain relight.', connectorId: 'higgsfield' });
    if (out.status !== 'quoted') throw new Error('expected quoted');
    await g.decisions.acceptQuote(out.quoteId);
    const made = (await g.pictures.list('veranza')).find((p) => p.madeNote.instruction === 'Plain relight.')!;
    expect(made.preservationFlag).toBeNull();
    expect(made.canSendToClient).toBe(true);
  });

  it('PX6 relabelAsConcept on a Concept rejects invalid-state, and a second call on a relabelled Finish does too', async () => {
    const g = fresh();
    expect((await rejection(g.pictures.relabelAsConcept('pic-vz-10'))).code).toBe('invalid-state');
    await g.pictures.relabelAsConcept('pic-vz-08');
    expect((await rejection(g.pictures.relabelAsConcept('pic-vz-08'))).code).toBe('invalid-state');
    expect((await rejection(g.pictures.relabelAsConcept('pic-none'))).code).toBe('not-found');
  });

  it('an empty instruction rejects invalid-input; an unknown source not-found', async () => {
    const g = fresh();
    const render = await sourceOf(g, 'render');
    const empty = g.pictures.make('veranza', { sourceId: render.id, label: 'finish', instruction: '   ', connectorId: 'higgsfield' });
    expect((await rejection(empty)).code).toBe('invalid-input');
    const unknown = g.pictures.make('veranza', { sourceId: 'src-none', label: 'finish', instruction: 'x', connectorId: 'higgsfield' });
    expect((await rejection(unknown)).code).toBe('not-found');
  });

  it('a declined Quote makes no picture', async () => {
    const g = fresh();
    const render = await sourceOf(g, 'render');
    const before = (await g.pictures.list('veranza')).length;
    const out = await g.pictures.make('veranza', { sourceId: render.id, label: 'finish', instruction: 'Declined.', connectorId: 'higgsfield' });
    if (out.status !== 'quoted') throw new Error('expected quoted');
    await g.decisions.declineQuote(out.quoteId);
    expect((await g.pictures.list('veranza')).length).toBe(before);
  });
});
