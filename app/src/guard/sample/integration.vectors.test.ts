// Vectors for the rules T15 changed while joining the screens (plan rule 14): each name starts with its rule's id.

import { createGuardUnderTest as createSampleGuard } from '../../../test-support';

const NOW = new Date('2026-12-09T10:00:00Z');
const fresh = () => createSampleGuard({ latencyMs: 0, applyStepMs: 0, now: () => NOW });

describe('integration vectors', () => {
  it('MX8 launch with 3ds Max not running starts it, brings its windows back and still attaches nothing', async () => {
    const g = fresh();
    const before = (await g.max.instances()).length;
    await g.demo!.setMaxRunning(false);
    expect((await g.max.status('veranza')).maxRunning).toBe(false);
    const attached = (await g.projects.get('veranza')).attachedScene!;
    const item = (await g.explorer.list('veranza')).find((e) => e.section === 'scenes' && e.name === attached.fileName)!;
    const window = await g.max.launch('veranza', item.id);
    expect(window.fileName).toBe(attached.fileName);
    const status = await g.max.status('veranza');
    expect(status.maxRunning).toBe(true);
    // The attached file's window came back; no second window was opened for it.
    expect((await g.max.instances()).length).toBe(before);
    // The session stays interrupted until the person resumes it.
    expect((await g.session.get('veranza')).state).toBe('interrupted');

    // A scene in no window opens a new one, and attaches nothing.
    await g.demo!.setMaxRunning(false);
    const cedar = (await g.explorer.list('cedar')).find((e) => e.section === 'scenes' && e.type === 'max')!;
    const opened = await g.max.launch('cedar', cedar.id);
    expect(opened.attachedToProjectId).toBeNull();
    expect((await g.projects.get('cedar')).attachedScene).toBeNull();
  });

  it('ST1 set-up counts the defaults as confirmed only when they are set during this run of set-up', async () => {
    const g = fresh();
    await g.setup.restart();
    const step = async () => (await g.setup.status()).steps.find((s) => s.id === 'defaults')!.state;
    expect(await step()).toBe('to-do');
    await g.settings.setDefaultCap(10000);
    expect(await step()).toBe('done');
    await g.setup.restart();
    expect(await step()).toBe('to-do');
  });

  it('KY3 storing a key signs back in the Connector that was signed out for want of it', async () => {
    const g = fresh();
    expect((await g.hub.connectors()).find((c) => c.id === 'runway')?.state).toBe('signed-out');
    await g.settings.storeKey('key-runway', 'anything');
    expect((await g.hub.connectors()).find((c) => c.id === 'runway')?.state).toBe('signed-in');
  });

  it('PJ2 becoming NDA leaves no waiting Quote that sends a picture out (it could never run)', async () => {
    const g = fresh();
    const out = await g.tools.submit({
      projectId: 'veranza',
      role: 'visualisation',
      requestKind: 'typed-action',
      action: 'picture.generate',
      paid: { connectorId: 'higgsfield', amountCents: 40, label: 'One picture' },
      sendsPicture: { connectorId: 'higgsfield' },
    });
    if (out.status !== 'quoted') throw new Error(`expected a Quote, got ${out.status}`);
    await g.projects.update('veranza', { setting: 'nda', confirmSettingChange: true });
    const quotes = Object.values((await g.conversation.get('veranza')).quotes);
    expect(quotes.find((q) => q.id === out.quoteId)?.state).toBe('declined');
    expect(quotes.filter((q) => q.state === 'awaiting')).toEqual([]);
  });

  it('HB1 the run the Guard undid is among MaxSlim\'s recent runs in the Hub list, once, and in its sheet', async () => {
    const g = fresh();
    const maxslim = (await g.hub.extensions()).find((e) => e.id === 'maxslim')!;
    expect(maxslim.recentRuns.filter((r) => r.id === 'run-0884')).toHaveLength(1);
    expect(maxslim.recentRuns.find((r) => r.id === 'run-0884')?.outcome).toBe('failed');
    const detail = await g.hub.extension('maxslim');
    expect(detail.recentRuns.filter((r) => r.id === 'run-0884')).toHaveLength(1);
  });
});
