// Vectors for the projects area (T14): the setting both ways, rename and cap, folders, duplicate, and Desk.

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

/** A Finish of a real render on veranza, quoted and left waiting. */
async function waitingFinishQuote(g: Guard): Promise<string> {
  const render = (await g.pictures.sources('veranza')).find((s) => s.kind === 'render')!;
  const out = await g.pictures.make('veranza', { sourceId: render.id, label: 'finish', instruction: 'Warm dusk light.', connectorId: 'higgsfield' });
  if (out.status !== 'quoted') throw new Error(`expected a Quote, got ${out.status}`);
  return out.quoteId;
}

const paidPicture = (g: Guard) =>
  g.tools.submit({
    projectId: 'veranza',
    role: 'visualisation',
    requestKind: 'typed-action',
    action: 'picture.generate',
    paid: { connectorId: 'higgsfield', amountCents: 60, label: 'Finish of camera C01' },
    sendsPicture: { connectorId: 'higgsfield' },
  });

describe('projects area', () => {
  it('PJ1 becoming NDA needs the confirmation; with it the setting is NDA, History has a project entry, and a paid picture is refused nda', async () => {
    const g = fresh();
    const e = await rejection(g.projects.update('veranza', { setting: 'nda' }));
    expect(e.code).toBe('confirmation-needed');
    expect((await g.projects.get('veranza')).setting).toBe('cloud-allowed');
    // Anything other than the boolean true is not a confirmation.
    const loose = await rejection(g.projects.update('veranza', { setting: 'nda', confirmSettingChange: 'yes' as unknown as boolean }));
    expect(loose.code).toBe('confirmation-needed');

    const project = await g.projects.update('veranza', { setting: 'nda', confirmSettingChange: true });
    expect(project.setting).toBe('nda');
    const history = await g.history.list('veranza');
    expect(history[0].kind).toBe('project');
    const out = await paidPicture(g);
    expect(out.status).toBe('refused');
    if (out.status === 'refused') expect(out.refusal.code).toBe('nda');
  });

  it('PJ2 a Finish quoted on veranza is declined when the Project becomes NDA, and spend is unchanged', async () => {
    const g = fresh();
    const quoteId = await waitingFinishQuote(g);
    const spend = (await g.projects.spend('veranza')).spendCents;
    await g.projects.update('veranza', { setting: 'nda', confirmSettingChange: true });
    const quote = (await g.conversation.get('veranza')).quotes[quoteId];
    expect(quote.state).toBe('declined');
    expect((await g.projects.spend('veranza')).spendCents).toBe(spend);
    expect((await rejection(g.decisions.acceptQuote(quoteId))).code).toBe('invalid-state');
  });

  it('PJ3 an empty name, a cap of 0 or a cap that is not whole cents is invalid-input and changes nothing', async () => {
    const g = fresh();
    expect((await rejection(g.projects.update('veranza', { name: '   ' }))).code).toBe('invalid-input');
    expect((await rejection(g.projects.update('veranza', { capCents: 0 }))).code).toBe('invalid-input');
    expect((await rejection(g.projects.update('veranza', { capCents: 12.5 }))).code).toBe('invalid-input');
    expect((await rejection(g.projects.update('veranza', { capCents: -100 }))).code).toBe('invalid-input');
    const p = await g.projects.get('veranza');
    expect(p.name).toBe('Trifecta Veranza');
    expect(p.capCents).toBe(10000);

    const renamed = await g.projects.update('veranza', { name: ' Veranza Towers ', capCents: 15000 });
    expect(renamed.name).toBe('Veranza Towers');
    expect(renamed.capCents).toBe(15000);
    expect((await g.projects.spend('veranza')).capCents).toBe(15000);
    expect((await rejection(g.projects.update('nowhere', { name: 'x' }))).code).toBe('not-found');
  });

  it('PJ4 duplicate makes a new Project with the same setting, cap, confirmed rules and folder links, and nothing else', async () => {
    const g = fresh();
    const before = await g.projects.list();
    const rules = (await g.rules.list('veranza')).filter((r) => r.state === 'confirmed').map((r) => r.text);
    const folders = (await g.projects.folders('veranza')).map((f) => f.path);
    const copy = await g.projects.duplicate('veranza', 'Veranza option B');
    expect(copy.id).not.toBe('veranza');
    expect(copy.name).toBe('Veranza option B');
    expect(copy.setting).toBe('cloud-allowed');
    expect(copy.capCents).toBe(10000);
    expect(copy.attachedScene).toBeNull();
    expect(copy.spendCents).toBe(0);
    expect(copy.archived).toBe(false);
    expect(await g.projects.list()).toHaveLength(before.length + 1);
    expect((await g.rules.list(copy.id)).map((r) => r.text).sort()).toEqual([...rules].sort());
    expect((await g.rules.list(copy.id)).every((r) => r.state === 'confirmed')).toBe(true);
    expect(await g.changes.list(copy.id)).toEqual([]);
    expect((await g.projects.folders(copy.id)).map((f) => f.path)).toEqual(folders);
    const history = await g.history.list(copy.id);
    expect(history).toHaveLength(1);
    expect(history[0].kind).toBe('project');
    expect(history[0].summary).toBe('Duplicated from Trifecta Veranza.');
    // The original is untouched.
    expect((await g.rules.list('veranza')).filter((r) => r.state === 'confirmed')).toHaveLength(rules.length);
    expect((await rejection(g.projects.duplicate('veranza', ' '))).code).toBe('invalid-input');
  });

  it('PJ5 veranza has one linked folder whose drive is offline; link adds one and unlink removes only the link', async () => {
    const g = fresh();
    const folders = await g.projects.folders('veranza');
    expect(folders.filter((f) => f.state === 'drive-offline')).toHaveLength(1);
    expect((await g.projects.get('veranza')).folderState).toBe('offline');
    expect((await g.projects.get('alder')).folderState).toBe('online');

    const linked = await g.projects.linkFolder('veranza', 'P:\\References\\Waterfront studies');
    expect(linked).toHaveLength(folders.length + 1);
    expect(linked.find((f) => f.path === 'P:\\References\\Waterfront studies')?.state).toBe('online');
    expect((await rejection(g.projects.linkFolder('veranza', 'P:\\References\\Waterfront studies'))).code).toBe('invalid-state');
    expect((await rejection(g.projects.linkFolder('veranza', '  '))).code).toBe('invalid-input');

    const items = (await g.library.search({})).length;
    const offline = folders.find((f) => f.state === 'drive-offline')!;
    const after = await g.projects.unlinkFolder('veranza', offline.path);
    expect(after.some((f) => f.path === offline.path)).toBe(false);
    expect((await g.projects.get('veranza')).folderState).toBe('online');
    expect((await g.library.search({})).length).toBe(items);
    expect((await rejection(g.projects.unlinkFolder('veranza', 'Q:\\nothing'))).code).toBe('not-found');
    // The Project's own folder stays linked.
    expect((await rejection(g.projects.unlinkFolder('veranza', 'P:\\Projects\\2026\\Trifecta Veranza'))).code).toBe('invalid-state');
  });

  it('PJ6 Desk lists deadlines and tasks for veranza; cedar is not linked; reading Desk writes nothing', async () => {
    const g = fresh();
    const historyBefore = (await g.history.list('veranza')).length;
    const desk = await g.projects.desk('veranza');
    expect(desk.linked).toBe(true);
    expect(desk.deskProjectName).not.toBeNull();
    expect(desk.deadlines.length).toBeGreaterThan(0);
    expect(desk.tasks.length).toBeGreaterThan(0);
    const cedar = await g.projects.desk('cedar');
    expect(cedar.linked).toBe(false);
    expect(cedar.deadlines).toEqual([]);
    expect(cedar.tasks).toEqual([]);
    expect((await g.history.list('veranza')).length).toBe(historyBefore);
    expect((await rejection(g.projects.desk('nowhere'))).code).toBe('not-found');
  });

  it('PJ7 NDA and back to Cloud Allowed leaves the declined Quote declined', async () => {
    const g = fresh();
    const quoteId = await waitingFinishQuote(g);
    await g.projects.update('veranza', { setting: 'nda', confirmSettingChange: true });
    const back = await g.projects.update('veranza', { setting: 'cloud-allowed', confirmSettingChange: true });
    expect(back.setting).toBe('cloud-allowed');
    expect((await g.conversation.get('veranza')).quotes[quoteId].state).toBe('declined');
    expect((await rejection(g.decisions.acceptQuote(quoteId))).code).toBe('invalid-state');
    const kinds = (await g.history.list('veranza')).slice(0, 4).map((h) => h.kind);
    expect(kinds.filter((k) => k === 'project')).toHaveLength(2);
  });
});
