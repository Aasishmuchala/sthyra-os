// Vectors for the proposals area (T4): proposals with options, chosen or dismissed by a person, and the
// sample requests that make them, including the terrace job shared by several Roles.

import { createGuardUnderTest as createSampleGuard } from '../../../../test-support';
import { GuardError, type ChatBlock, type Proposal } from '../../types';
import type { SampleGuard } from '../../client';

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

/** Sends a sample request and answers the reply's blocks. */
async function ask(g: SampleGuard, requestId: string): Promise<ChatBlock[]> {
  const before = (await g.conversation.get('veranza')).messages.length;
  await g.conversation.send('veranza', { text: '', suggestionId: requestId });
  const messages = (await g.conversation.get('veranza')).messages;
  expect(messages.length).toBe(before + 2);
  return messages[messages.length - 1].blocks;
}

async function proposalFrom(g: SampleGuard, requestId: string): Promise<Proposal> {
  const blocks = await ask(g, requestId);
  const block = blocks.find((b) => b.type === 'proposal');
  if (!block || block.type !== 'proposal') throw new Error('no proposal block');
  return g.proposals.get(block.proposalId);
}

describe('proposals area', () => {
  it('registers the five requests for veranza in their groups, after Suggested and Free Script', async () => {
    const g = fresh();
    const groups = await g.conversation.sampleRequests('veranza');
    const names = groups.map((group) => group.group);
    expect(names.slice(0, 2)).toEqual(['Suggested', 'Free Script']);
    for (const [group, id] of [
      ['Lighting', 'veranza-light-c03'],
      ['Cameras', 'veranza-cameras-court'],
      ['Landscape', 'veranza-planting-podium'],
      ['Modelling', 'veranza-component-louvres'],
      ['Several Roles', 'veranza-terrace-roles'],
    ]) {
      expect(groups.find((x) => x.group === group)?.requests.map((r) => r.id)).toContain(id);
    }
    expect((await g.conversation.sampleRequests('alder')).map((x) => x.group)).toEqual(['Suggested']);
  });

  it('PR1 choosing a lighting option makes a Change naming every light in its rows; nothing changes before approve', async () => {
    const g = fresh();
    const proposal = await proposalFrom(g, 'veranza-light-c03');
    expect(proposal.kind).toBe('lighting-match');
    expect(proposal.extensionName).toBe('MaxGaffer');
    expect(proposal.options).toHaveLength(3);
    expect(proposal.state).toBe('open');
    const option = proposal.options[0];
    const lightsBefore = await g.scene.objects('veranza', { layer: 'LIGHTS', limit: 200 });

    const chosen = await g.proposals.choose(proposal.id, option.id);
    expect(chosen.state).toBe('chosen');
    expect(chosen.chosenOptionId).toBe(option.id);
    expect(chosen.outcome?.status).toBe('awaiting-decision');
    if (chosen.outcome?.status !== 'awaiting-decision') throw new Error('expected awaiting-decision');
    const change = await g.changes.get(chosen.outcome.changeId);
    expect(change.state).toBe('awaiting-approval');
    expect(change.requestKind).toBe('extension-command');
    expect(change.action).toBe('maxgaffer.match-camera');
    // A lighting option changes the lights' settings, never their position.
    expect(change.kind).toBe('set-property');
    for (const item of change.items) {
      expect(item.property).toBe('Light settings');
      expect(item.before).toBe('As lit now');
      expect(item.after).toBe(option.rows.find((r) => r.label === item.objectName)!.value);
    }
    const items = change.items.map((i) => i.objectName);
    for (const row of option.rows) expect(items).toContain(row.label);
    expect(items).toHaveLength(option.rows.length);

    const lightsAfter = await g.scene.objects('veranza', { layer: 'LIGHTS', limit: 200 });
    expect(lightsAfter).toEqual(lightsBefore);
    const changesBefore = (await g.changes.list('veranza')).length;
    await g.decisions.approve(change.id);
    expect((await g.changes.get(change.id)).state).toBe('awaiting-verdict');
    expect((await g.changes.list('veranza')).length).toBe(changesBefore);
  });

  it('PR2 choosing a camera option is an Add: done, nothing that existed altered, one new object on a Sthyra layer', async () => {
    const g = fresh();
    // MaxDirector is seeded switched off in the Hub; switched off, the Guard refuses the option and the proposal stays open.
    const proposal = await proposalFrom(g, 'veranza-cameras-court');
    const refused = await g.proposals.choose(proposal.id, proposal.options[0].id);
    expect(refused.state).toBe('open');
    expect(refused.outcome?.status).toBe('refused');
    if (refused.outcome?.status === 'refused') expect(refused.outcome.refusal.code).toBe('extension-off');

    await g.hub.setExtensionEnabled('maxdirector', true);
    const changes = await g.changes.list('veranza');
    const before = await g.scene.objects('veranza');
    const chosen = await g.proposals.choose(proposal.id, proposal.options[0].id);
    expect(chosen.state).toBe('chosen');
    expect(chosen.outcome?.status).toBe('done');
    if (chosen.outcome?.status !== 'done') throw new Error('expected done');
    expect(chosen.outcome.level).toBe('add');
    expect(await g.changes.list('veranza')).toEqual(changes);
    const after = await g.scene.objects('veranza');
    expect(after.total).toBe(before.total + 1);
    const added = (await g.scene.objects('veranza', { text: 'Sthyra_Cam_Court_A' })).rows;
    expect(added).toHaveLength(1);
    expect(added[0].layer.startsWith('Sthyra_')).toBe(true);
    expect(added[0].kind).toBe('camera');
  });

  it('PR3 choosing twice, or choosing after dismiss, rejects invalid-state', async () => {
    const g = fresh();
    const lighting = await proposalFrom(g, 'veranza-light-c03');
    await g.proposals.choose(lighting.id, lighting.options[1].id);
    expect((await rejection(g.proposals.choose(lighting.id, lighting.options[2].id))).code).toBe('invalid-state');
    expect((await rejection(g.proposals.dismiss(lighting.id))).code).toBe('invalid-state');

    const louvres = await proposalFrom(g, 'veranza-component-louvres');
    const dismissed = await g.proposals.dismiss(louvres.id);
    expect(dismissed.state).toBe('dismissed');
    expect((await rejection(g.proposals.choose(louvres.id, louvres.options[0].id))).code).toBe('invalid-state');
    expect((await rejection(g.proposals.dismiss(louvres.id))).code).toBe('invalid-state');
    expect((await g.proposals.get(louvres.id)).outcome).toBeNull();
  });

  it('PR4 the planting proposal carries its gate sentence; a component proposal carries its own', async () => {
    const g = fresh();
    const planting = await proposalFrom(g, 'veranza-planting-podium');
    expect(planting.gate).toBe(
      'Forest Pack has no official scripting reference. Until a one-day test on the workstation passes, planting is placed as proxies.',
    );
    expect(planting.options).toHaveLength(2);
    const component = await proposalFrom(g, 'veranza-component-louvres');
    expect(component.gate).toBe('Simple repeating components only. Reshaping the building by instruction is not offered.');
    const chosen = await g.proposals.choose(planting.id, planting.options[1].id);
    expect(chosen.outcome?.status).toBe('done');
    const rows = (await g.scene.objects('veranza', { layer: 'Sthyra_Planting', limit: 200 })).rows;
    expect(rows).toHaveLength(5);
  });

  it('PR5 the terrace job replies with one plan of three Roles and one review by the Creative Director', async () => {
    const g = fresh();
    const blocks = await ask(g, 'veranza-terrace-roles');
    const plans = blocks.filter((b) => b.type === 'plan');
    const reviews = blocks.filter((b) => b.type === 'review');
    expect(plans).toHaveLength(1);
    expect(reviews).toHaveLength(1);
    const planBlock = plans[0];
    if (planBlock.type !== 'plan') throw new Error('expected a plan');
    const plan = (await g.conversation.get('veranza')).plans[planBlock.planId];
    expect(new Set(plan.steps.map((s) => s.role)).size).toBe(3);
    const review = reviews[0];
    if (review.type !== 'review') throw new Error('expected a review');
    expect(review.role).toBe('creative-director');
    expect(review.verdict).toBe('worth-a-look');
    expect(review.rows.length).toBeGreaterThan(0);
  });

  it('a proposal never runs by itself; unknown ids reject not-found; the seeded proposal is open on veranza', async () => {
    const g = fresh();
    const historyBefore = (await g.history.list('veranza')).length;
    const changesBefore = (await g.changes.list('veranza')).length;
    await proposalFrom(g, 'veranza-light-c03');
    expect((await g.changes.list('veranza')).length).toBe(changesBefore);
    expect((await g.history.list('veranza')).length).toBe(historyBefore);
    expect((await rejection(g.proposals.get('prop-none'))).code).toBe('not-found');
    expect((await rejection(g.proposals.choose('prop-none', 'opt-a'))).code).toBe('not-found');
    expect((await rejection(g.proposals.dismiss('prop-none'))).code).toBe('not-found');
    const seeded = await g.proposals.get('prop-veranza-c03');
    expect(seeded.state).toBe('open');
    expect((await rejection(g.proposals.choose(seeded.id, 'opt-z'))).code).toBe('not-found');
    expect((await g.conversation.get('veranza')).proposals['prop-veranza-c03']).toBeDefined();
  });

  it('a lighting option on a busy 3ds Max is refused and the proposal stays open', async () => {
    const g = fresh();
    const proposal = await proposalFrom(g, 'veranza-light-c03');
    await g.demo!.setMaxConnection('veranza', 'busy');
    const refused = await g.proposals.choose(proposal.id, proposal.options[0].id);
    expect(refused.state).toBe('open');
    expect(refused.outcome?.status).toBe('refused');
    if (refused.outcome?.status === 'refused') expect(refused.outcome.refusal.code).toBe('max-busy');
    await g.demo!.setMaxConnection('veranza', 'connected');
    expect((await g.proposals.choose(proposal.id, proposal.options[0].id)).state).toBe('chosen');
  });
});
