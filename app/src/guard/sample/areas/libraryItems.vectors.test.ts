// Vectors for the libraryItems area (plan N5). Each test name starts with its vector id.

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

async function everyHistory(g: Guard) {
  const projects = await g.projects.list();
  return Promise.all(projects.map((p) => g.history.list(p.id)));
}

const MATERIAL = 'lib-m04'; // Concrete, board-formed
const UNKNOWN = 'lib-m14'; // Brick, clinker grey: source unknown
const ASSET = 'lib-a01'; // Olive tree, with a proxy
const GENERATED = 'lib-a08'; // Background shrub mass

describe('libraryItems vectors', () => {
  it('LI1 itemDetail of a material lists its maps; of an asset its facts', async () => {
    const g = fresh();
    const material = await g.library.itemDetail(MATERIAL);
    expect(material.kind).toBe('material');
    expect(material.maps.length).toBeGreaterThan(0);
    expect(material.maps.every((m) => m.name && typeof m.present === 'boolean')).toBe(true);
    expect(material.folderPath).not.toBe('');

    const brick = await g.library.itemDetail(UNKNOWN);
    expect(brick.maps.some((m) => !m.present)).toBe(true);
    expect(brick.incomplete).toContain('No normal map');
    expect(brick.incomplete).toContain('Largest map is 1K');

    const asset = await g.library.itemDetail(ASSET);
    const labels = asset.facts.map((f) => f.label);
    expect(labels).toEqual(['Polygons', 'Largest texture', 'Scale', 'Format', 'Proxy', 'Renderer fit']);
    expect(asset.maps).toEqual([]);

    const warned = await g.library.itemDetail('lib-a03');
    expect(warned.facts.some((f) => f.flag === 'warning')).toBe(true);
    expect(warned.incomplete.length).toBeGreaterThan(0);

    expect((await rejection(g.library.itemDetail('lib-nothing'))).code).toBe('not-found');
  });

  it('LI2 writeLicenceNote needs a Source and a licence, is written once, and the item leaves "source unknown"', async () => {
    const g = fresh();
    expect((await g.library.search({ sourceUnknownOnly: true })).map((i) => i.id)).toContain(UNKNOWN);

    const empty = await rejection(g.library.writeLicenceNote(UNKNOWN, { source: 'Studio archive', licence: '  ', account: null, date: '' }));
    expect(empty.code).toBe('invalid-input');
    const noSource = await rejection(g.library.writeLicenceNote(UNKNOWN, { source: '', licence: 'Studio own', account: null, date: '' }));
    expect(noSource.code).toBe('invalid-input');

    const item = await g.library.writeLicenceNote(UNKNOWN, { source: 'Studio archive', licence: 'Studio own', account: '', date: '' });
    expect(item.licenceNote).toEqual({ source: 'Studio archive', licence: 'Studio own', account: null, date: NOW.toISOString() });
    expect((await g.library.search({ sourceUnknownOnly: true })).map((i) => i.id)).not.toContain(UNKNOWN);
    expect((await g.library.itemDetail(UNKNOWN)).licenceNote?.source).toBe('Studio archive');

    const again = await rejection(g.library.writeLicenceNote(UNKNOWN, { source: 'Other', licence: 'Other', account: null, date: '' }));
    expect(again.code).toBe('invalid-state');
    const hasNote = await rejection(g.library.writeLicenceNote(MATERIAL, { source: 'Other', licence: 'Other', account: null, date: '' }));
    expect(hasNote.code).toBe('invalid-state');
  });

  it("LI3 useInScene of a material on veranza is a Change awaiting a decision on the selection", async () => {
    const g = fresh();
    const status = await g.max.status('veranza');
    const out = await g.library.useInScene(MATERIAL, 'veranza');
    expect(out.status).toBe('awaiting-decision');
    if (out.status !== 'awaiting-decision') return;
    const change = await g.changes.get(out.changeId);
    expect(change.kind).toBe('assign-material');
    expect(change.state).toBe('awaiting-approval');
    expect(change.items.map((i) => i.objectName)).toEqual(status.selection.names);
    expect(change.items.every((i) => i.after === 'Concrete, board-formed')).toBe(true);
  });

  it('LI3 with nothing selected it rejects invalid-state naming the scene', async () => {
    const g = fresh();
    const scene = (await g.projects.get('veranza')).attachedScene!.fileName;
    // Attaching again starts with nothing selected.
    await g.max.detach('veranza');
    await g.max.attach('veranza', scene);
    expect((await g.max.status('veranza')).selection.count).toBe(0);
    const before = (await g.changes.list('veranza')).length;
    const err = await rejection(g.library.useInScene(MATERIAL, 'veranza'));
    expect(err.code).toBe('invalid-state');
    expect(err.message).toBe(`Nothing is selected in ${scene}.`);
    expect((await g.changes.list('veranza')).length).toBe(before);
    expect((await rejection(g.library.useInScene('lib-nothing', 'veranza'))).code).toBe('not-found');
  });

  it('LI4 useInScene on cedar is refused: no Attached Scene', async () => {
    const g = fresh();
    const material = await g.library.useInScene(MATERIAL, 'cedar');
    expect(material.status).toBe('refused');
    if (material.status === 'refused') expect(material.refusal.code).toBe('no-attached-scene');
    const asset = await g.library.useInScene(ASSET, 'cedar');
    expect(asset.status).toBe('refused');
    if (asset.status === 'refused') expect(asset.refusal.code).toBe('no-attached-scene');
  });

  it('LI5 useInScene of an asset on veranza is an Add onto Sthyra_Assets; no Change', async () => {
    const g = fresh();
    const changesBefore = await g.changes.list('veranza');
    const before = await g.scene.objects('veranza', { layer: 'Sthyra_Assets' });
    const out = await g.library.useInScene(ASSET, 'veranza');
    expect(out.status).toBe('done');
    if (out.status !== 'done') return;
    expect(out.level).toBe('add');
    expect(out.rows.find((r) => r.label === 'Layer')?.value).toBe('Sthyra_Assets');
    expect(out.rows.find((r) => r.label === 'Placed as')?.value).toBe('A V-Ray proxy');
    expect(await g.changes.list('veranza')).toEqual(changesBefore);
    const after = await g.scene.objects('veranza', { layer: 'Sthyra_Assets' });
    expect(after.total).toBe(before.total + 1);
    expect(after.rows.every((r) => r.layer === 'Sthyra_Assets')).toBe(true);
    expect((await g.library.itemDetail(ASSET)).usedIn).toContain('Trifecta Veranza');
  });

  it('LI6 a Generated Asset: foreground refused until promoted; background always', async () => {
    const g = fresh();
    const refused = await rejection(g.library.useInScene(GENERATED, 'veranza', { placing: 'foreground' }));
    expect(refused.code).toBe('generated-asset-not-promoted');

    const background = await g.library.useInScene(GENERATED, 'veranza', { placing: 'background' });
    expect(background.status).toBe('done');

    const promoted = await g.library.promoteGenerated(GENERATED);
    expect(promoted.promotedBy).toBeTruthy();
    expect(promoted.promotedAt).toBe(NOW.toISOString());
    expect((await rejection(g.library.promoteGenerated(GENERATED))).code).toBe('invalid-state');
    expect((await rejection(g.library.promoteGenerated(ASSET))).code).toBe('invalid-state');

    const foreground = await g.library.useInScene(GENERATED, 'veranza', { placing: 'foreground' });
    expect(foreground.status).toBe('done');
  });

  it('LI7 searchByOwnPicture returns matches and sends nothing anywhere', async () => {
    const g = fresh();
    const before = await everyHistory(g);
    const matches = await g.library.searchByOwnPicture('photo.jpg');
    expect(matches.length).toBeGreaterThan(0);
    expect(matches.every((m) => m.similarity > 0 && m.similarity <= 1)).toBe(true);
    const sorted = [...matches].sort((a, b) => b.similarity - a.similarity);
    expect(matches).toEqual(sorted);
    expect(await g.library.searchByOwnPicture('another-wall.png')).not.toHaveLength(0);
    expect(await everyHistory(g)).toEqual(before);
    expect((await rejection(g.library.searchByOwnPicture('  '))).code).toBe('invalid-input');
  });
});
