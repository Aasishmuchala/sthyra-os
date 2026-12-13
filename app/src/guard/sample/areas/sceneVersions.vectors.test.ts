// The sceneVersions vectors (plan N5): numbered scene versions, what changed between two, and Set Aside.
// Each test name starts with its vector id.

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

describe('sceneVersions', () => {
  it('SV1 veranza has five versions, newest first, exactly one attached', async () => {
    const g = fresh();
    const versions = await g.scene.versions('veranza');
    expect(versions.map((v) => v.version)).toEqual([14, 13, 12, 11, 10]);
    expect(versions.filter((v) => v.isAttached).map((v) => v.fileName)).toEqual(['Veranza_Tower_A_v14.max']);
    expect((await g.scene.versions('alder')).length).toBe(3);
    expect((await g.scene.versions('birchfield')).length).toBe(3);
    const cedar = await g.scene.versions('cedar');
    expect(cedar.length).toBe(1);
    expect(cedar[0].isAttached).toBe(false);
  });

  it('SV1 an unknown Project rejects not-found', async () => {
    const g = fresh();
    expect((await rejection(g.scene.versions('nowhere'))).code).toBe('not-found');
  });

  it('SV2 saving a new version makes v15 the Attached Scene and leaves v14 untouched', async () => {
    const g = fresh();
    const before = (await g.scene.versions('veranza')).find((v) => v.version === 14)!;
    const requests = (await g.history.list('veranza', { kinds: ['request'] })).length;
    const saved = await g.scene.saveAsVersion('veranza', 'before the canopy change');
    expect(saved.version).toBe(15);
    expect(saved.fileName).toBe('Veranza_Tower_A_v15.max');
    expect(saved.note).toBe('before the canopy change');
    expect(saved.isAttached).toBe(true);
    const versions = await g.scene.versions('veranza');
    expect(versions[0].id).toBe(saved.id);
    expect(versions.filter((v) => v.isAttached).map((v) => v.version)).toEqual([15]);
    const v14 = versions.find((v) => v.version === 14)!;
    expect({ ...v14, isAttached: true }).toEqual(before);
    expect((await g.projects.get('veranza')).attachedScene?.fileName).toBe('Veranza_Tower_A_v15.max');
    expect((await g.max.status('veranza')).attachedScene?.fileName).toBe('Veranza_Tower_A_v15.max');
    expect((await g.explorer.list('veranza')).some((e) => e.name === 'Veranza_Tower_A_v15.max' && e.isAttached)).toBe(true);
    expect((await g.history.list('veranza', { kinds: ['request'] })).length).toBe(requests + 1);
  });

  it('SV2 saving twice never reuses a file name', async () => {
    const g = fresh();
    const a = await g.scene.saveAsVersion('veranza');
    const b = await g.scene.saveAsVersion('veranza');
    expect([a.fileName, b.fileName]).toEqual(['Veranza_Tower_A_v15.max', 'Veranza_Tower_A_v16.max']);
    expect(a.note).toBe('');
  });

  it('SV2 on busy alder it rejects max-unavailable; on cedar, with no Attached Scene, invalid-state', async () => {
    const g = fresh();
    const busy = await rejection(g.scene.saveAsVersion('alder', 'x'));
    expect(busy.code).toBe('max-unavailable');
    expect((await g.scene.versions('alder')).length).toBe(3);
    expect((await rejection(g.scene.saveAsVersion('cedar'))).code).toBe('invalid-state');
  });

  it('SV2 a saved version lists the Changes applied since the one before it', async () => {
    const g = fresh();
    await g.decisions.approve('chg-0147');
    await g.decisions.keep('chg-0147');
    const saved = await g.scene.saveAsVersion('veranza');
    const v14 = (await g.scene.versions('veranza')).find((v) => v.version === 14)!;
    const comparison = await g.scene.compare('veranza', v14.id, saved.id);
    expect(comparison.rows.map((r) => [r.kind, r.objectName, r.changeId])).toEqual([
      ['material', 'Facade_Cladding_West_T1', 'chg-0147'],
      ['material', 'Facade_Cladding_West_T2', 'chg-0147'],
      ['material', 'Facade_Cladding_West_Return', 'chg-0147'],
    ]);
  });

  it('SV3 comparing v12 with v14 gives the rows of 12 to 13, then 13 to 14', async () => {
    const g = fresh();
    const versions = await g.scene.versions('veranza');
    const id = (n: number) => versions.find((v) => v.version === n)!.id;
    const a = await g.scene.compare('veranza', id(12), id(13));
    const b = await g.scene.compare('veranza', id(13), id(14));
    const both = await g.scene.compare('veranza', id(12), id(14));
    expect(both.rows).toEqual([...a.rows, ...b.rows]);
    expect(both.from).toBe(id(12));
    expect(both.to).toBe(id(14));
    expect(b.rows.some((r) => r.kind === 'moved')).toBe(true);
    expect(b.rows.filter((r) => r.kind === 'material' && r.changeId !== null).length).toBe(2);
    // Asked the other way round, the answer is the same.
    expect((await g.scene.compare('veranza', id(14), id(12))).rows).toEqual(both.rows);
  });

  it('SV3 comparing a version with itself rejects invalid-input; an unknown version rejects not-found', async () => {
    const g = fresh();
    const v14 = (await g.scene.versions('veranza'))[0];
    expect((await rejection(g.scene.compare('veranza', v14.id, v14.id))).code).toBe('invalid-input');
    expect((await rejection(g.scene.compare('veranza', v14.id, 'ver-none'))).code).toBe('not-found');
    const alder = (await g.scene.versions('alder'))[0];
    expect((await rejection(g.scene.compare('veranza', v14.id, alder.id))).code).toBe('not-found');
  });

  it('SA1 Set Aside on veranza lists the two hoarding objects from chg-0130', async () => {
    const g = fresh();
    const objects = await g.scene.setAside('veranza');
    expect(objects.map((o) => o.name).sort()).toEqual(['Site_Hoarding_East', 'Site_Hoarding_North']);
    expect(objects.every((o) => o.changeId === 'chg-0130' && o.originalLayer === 'SITE_Temporary')).toBe(true);
    expect(objects.every((o) => o.by === 'Meera')).toBe(true);
    expect(await g.scene.setAside('cedar')).toEqual([]);
  });

  it('SA2 after reverse(chg-0130) the list is empty and both objects are back on SITE_Temporary', async () => {
    const g = fresh();
    await g.decisions.reverse('chg-0130');
    expect(await g.scene.setAside('veranza')).toEqual([]);
    const page = await g.scene.objects('veranza', { text: 'Site_Hoarding' });
    expect(page.rows.map((r) => r.layer)).toEqual(['SITE_Temporary', 'SITE_Temporary']);
    expect(page.rows.every((r) => !r.setAside)).toBe(true);
  });
});
