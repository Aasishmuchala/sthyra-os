// Vectors for the librarySources area (T10): LB1 to LB16. Each test name starts with its vector id.

import { createGuardUnderTest as createSampleGuard } from '../../../../test-support';
import { GuardError, type HoldingItem } from '../../types';

const NOW = new Date('2026-12-09T10:00:00Z');
const fresh = (applyStepMs = 0) => createSampleGuard({ latencyMs: 0, applyStepMs, now: () => NOW });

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

async function holdingOf(g: Guard, id: string): Promise<HoldingItem | undefined> {
  return (await g.library.holding()).find((h) => h.id === id);
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('librarySources vectors', () => {
  it('LB1 an Open download becomes a Holding item with its own Licence Note, and is not yet in the Library', async () => {
    const g = fresh();
    const results = await g.library.searchSource('polyhaven', 'travertine');
    expect(results.length).toBeGreaterThan(0);
    const item = await g.library.download(results[0].id);
    expect(item.origin).toBe('by-itself');
    expect(item.sourceId).toBe('polyhaven');
    expect(item.licenceNote).not.toBeNull();
    expect(item.licenceNote!.licence).toMatch(/^CC0/);
    expect(item.licenceNote!.account).toBeNull();
    expect(item.licenceNote!.source).toBe('Poly Haven');
    expect(item.licenceNote!.date).toBe(NOW.toISOString());
    expect(await holdingOf(g, item.id)).toBeDefined();
    expect(await g.library.search({ text: 'travertine_slab' })).toEqual([]);
  });

  it('LB2 once its checks pass, filing puts it in the Library with that Licence Note and it leaves the Holding Folder', async () => {
    const g = fresh();
    const [result] = await g.library.searchSource('polyhaven', 'travertine');
    const item = await g.library.download(result.id);
    const held = await holdingOf(g, item.id);
    expect(held!.state).toBe('passed');
    const filed = await g.library.fileIntoLibrary(item.id);
    expect(filed.licenceNote).toEqual(item.licenceNote);
    const found = await g.library.search({ text: 'travertine_slab' });
    expect(found.map((i) => i.id)).toEqual([filed.id]);
    expect(found[0].licenceNote).toEqual(item.licenceNote);
    expect(await holdingOf(g, item.id)).toBeUndefined();
    const again = await g.library.searchSource('polyhaven', 'travertine');
    expect(again.find((r) => r.id === result.id)!.inLibrary).toBe(true);
  });

  it('LB3 an Account download needs the artist present, carries the account, and goes one at a time', async () => {
    const g = fresh(40);
    const results = await g.library.searchSource('sketchfab', '');
    expect(results).toHaveLength(4);
    const missing = await rejection(g.library.download(results[0].id));
    expect(missing.code).toBe('artist-must-be-present');
    const missingFalse = await rejection(g.library.download(results[0].id, { artistPresent: false }));
    expect(missingFalse.code).toBe('artist-must-be-present');

    const first = await g.library.download(results[0].id, { artistPresent: true });
    expect(first.origin).toBe('one-at-a-time');
    expect(first.licenceNote!.account).toBe('Studio account');
    expect(first.state).toBe('checking');
    const second = await rejection(g.library.download(results[2].id, { artistPresent: true }));
    expect(second.code).toBe('one-at-a-time');

    await wait(80);
    expect((await holdingOf(g, first.id))!.state).toBe('passed');
    const third = await g.library.download(results[2].id, { artistPresent: true });
    expect(third.origin).toBe('one-at-a-time');
  });

  it('LB4 an Account Source signed out refuses connector-unavailable', async () => {
    const g = fresh();
    await g.hub.signOut('sketchfab');
    const [result] = await g.library.searchSource('sketchfab', '').catch(() => [{ id: 'res-sf-01' }]);
    const error = await rejection(g.library.download(result.id, { artistPresent: true }));
    expect(error.code).toBe('connector-unavailable');
    const holding = await g.library.holding();
    expect(holding.some((h) => h.fileName === 'bistro_chair_bentwood.fbx')).toBe(false);
  });

  it('LB5 a pasted Poly Haven address is allowed and Open, with or without a scheme', async () => {
    const g = fresh();
    const bare = await g.library.checkLink('polyhaven.com/a/travertine_slab');
    expect(bare.allowed).toBe(true);
    expect(bare.sourceClass).toBe('open');
    expect(bare.sourceId).toBe('polyhaven');
    expect(bare.sourceName).toBe('Poly Haven');
    const schemed = await g.library.checkLink('https://polyhaven.com/a/travertine_slab');
    expect({ ...schemed, address: '' }).toEqual({ ...bare, address: '' });
  });

  it('LB6 fetchLink refuses a By Hand Source, an unknown host and an empty address in the Guard\'s words', async () => {
    const g = fresh();
    const byHand = await rejection(g.library.fetchLink('poliigon.com/textures/brushed-steel'));
    expect(byHand.code).toBe('no-official-route');
    expect(byHand.message).toBe('Poliigon has no official route for programs. Download it yourself, then file it by hand.');
    const cosmos = await rejection(g.library.fetchLink('cosmos.chaos.com/models/olive'));
    expect(cosmos.code).toBe('no-official-route');
    const unknown = await rejection(g.library.fetchLink('example.org/x'));
    expect(unknown.code).toBe('unknown-source');
    expect(unknown.message).toBe('This address is not a Source Sthyra OS knows. Download it yourself, then file it by hand.');
    const empty = await rejection(g.library.fetchLink(''));
    expect(empty.code).toBe('invalid-input');
    const spaces = await rejection(g.library.checkLink('   '));
    expect(spaces.code).toBe('invalid-input');
    const byHandCheck = await g.library.checkLink('poliigon.com/textures/brushed-steel');
    expect(byHandCheck.allowed).toBe(false);
    expect(byHandCheck.sourceClass).toBe('by-hand');
    const unknownCheck = await g.library.checkLink('example.org/x');
    expect(unknownCheck.allowed).toBe(false);
    expect(unknownCheck.sourceId).toBeNull();
    expect((await g.library.holding()).length).toBe(7);
  });

  it('LB7 filing by hand needs a licence; the Licence Note is what the person wrote, dated today', async () => {
    const g = fresh();
    const files = await g.library.byHandFiles();
    expect(files).toHaveLength(5);
    const walnut = files.find((f) => f.fileName === 'walnut_crown_cut_4k.zip')!;
    const base = { fileName: walnut.fileName, sourceId: 'poliigon', otherSourceName: null, account: 'Studio account', kind: 'material' as const };
    expect((await rejection(g.library.fileByHand({ ...base, licence: '' }))).code).toBe('invalid-input');
    expect((await rejection(g.library.fileByHand({ ...base, licence: '   ' }))).code).toBe('invalid-input');
    expect((await rejection(g.library.fileByHand({ ...base, sourceId: null, licence: 'Poliigon standard licence' }))).code).toBe('invalid-input');
    expect((await rejection(g.library.fileByHand({ ...base, sourceId: 'nowhere', licence: 'Poliigon standard licence' }))).code).toBe(
      'invalid-input',
    );
    const item = await g.library.fileByHand({ ...base, licence: 'Poliigon standard licence' });
    expect(item.origin).toBe('by-hand');
    expect(item.licenceNote).toEqual({ source: 'Poliigon', licence: 'Poliigon standard licence', account: 'Studio account', date: NOW.toISOString() });
    const other = await g.library.fileByHand({
      fileName: 'brass_brushed_aged.zip',
      sourceId: null,
      otherSourceName: 'Texture Haven Archive',
      licence: 'Bought outright, studio use',
      account: null,
      kind: 'material',
    });
    expect(other.sourceName).toBe('Texture Haven Archive');
    expect(other.licenceNote).toEqual({ source: 'Texture Haven Archive', licence: 'Bought outright, studio use', account: null, date: NOW.toISOString() });
  });

  it('LB8 a file whose type is not recognised fails "File type" and cannot be filed', async () => {
    const g = fresh();
    const item = await g.library.fileByHand({
      fileName: 'texture_pack_setup.exe',
      sourceId: 'poliigon',
      otherSourceName: null,
      licence: 'Poliigon standard licence',
      account: null,
      kind: 'material',
    });
    const held = (await holdingOf(g, item.id))!;
    expect(held.state).toBe('failed');
    expect(held.checks.find((c) => c.name === 'File type')!.state).toBe('failed');
    const error = await rejection(g.library.fileIntoLibrary(item.id));
    expect(error.code).toBe('holding-checks-not-passed');
    await g.library.discard(item.id);
    expect(await holdingOf(g, item.id)).toBeUndefined();
  });

  it('LB9 a .max file waits for 3ds Max to check its scripts while no Project is connected', async () => {
    const g = fresh();
    await g.demo!.setMaxRunning(false);
    const item = await g.library.fileByHand({
      fileName: 'reception_desk_curved.max',
      sourceId: null,
      otherSourceName: 'Manufacturer download',
      licence: 'Free for project use',
      account: null,
      kind: 'asset',
    });
    const detail = await g.library.holdingItem(item.id);
    const scripts = detail.checkDetail.find((c) => c.name === 'Opened with embedded scripts blocked')!;
    expect(scripts.state).toBe('waiting');
    expect(scripts.needsMax).toBe(true);
    expect(scripts.detail).toBe('Needs 3ds Max. It runs when a scene is attached.');
    expect(detail.state).not.toBe('passed');
    expect((await rejection(g.library.fileIntoLibrary(item.id))).code).toBe('holding-checks-not-passed');

    await g.demo!.setMaxRunning(true);
    const after = await g.library.holdingItem(item.id);
    expect(after.checkDetail.find((c) => c.name === 'Opened with embedded scripts blocked')!.state).toBe('passed');
    expect(after.state).toBe('passed');
  });

  it('LB10 a by-hand item whose Licence Note is emptied cannot be filed (rule HF)', async () => {
    const g = fresh();
    const item = await g.library.fileByHand({
      fileName: 'walnut_crown_cut_4k.zip',
      sourceId: 'poliigon',
      otherSourceName: null,
      licence: 'Poliigon standard licence',
      account: 'Studio account',
      kind: 'material',
    });
    const emptied = await g.library.setHoldingLicenceNote(item.id, { ...item.licenceNote!, licence: '' });
    expect(emptied.licenceNote!.licence).toBe('');
    const error = await rejection(g.library.fileIntoLibrary(item.id));
    expect(error.code).toBe('licence-note-incomplete');
    expect(await holdingOf(g, item.id)).toBeDefined();
    await g.library.setHoldingLicenceNote(item.id, { ...item.licenceNote!, licence: 'Poliigon standard licence' });
    const filed = await g.library.fileIntoLibrary(item.id);
    expect(filed.licenceNote!.licence).toBe('Poliigon standard licence');
    expect((await rejection(g.library.setHoldingLicenceNote(item.id, item.licenceNote!))).code).toBe('not-found');
  });

  it('LB11 folders: four seeded, one offline; linking indexes in place; unlinking removes no Library item', async () => {
    const g = fresh();
    const folders = await g.library.folders();
    expect(folders).toHaveLength(4);
    expect(folders.filter((f) => f.state === 'drive-offline')).toHaveLength(1);
    const before = (await g.library.search({})).length;
    const linked = await g.library.linkFolder('\\\\studio-nas\\library\\entourage');
    expect(linked.state).toBe('indexing');
    expect(linked.storage).toBe('nas');
    expect(await g.library.folders()).toHaveLength(5);
    expect((await rejection(g.library.linkFolder('\\\\studio-nas\\library\\entourage'))).code).toBe('invalid-state');
    expect((await rejection(g.library.linkFolder('  '))).code).toBe('invalid-input');
    await g.library.unlinkFolder(linked.id);
    expect(await g.library.folders()).toHaveLength(4);
    expect((await g.library.search({})).length).toBe(before);
    expect((await rejection(g.library.unlinkFolder(linked.id))).code).toBe('not-found');
  });

  it('LB12 no method of this area returns a Library item', async () => {
    const g = fresh();
    const isLibraryItem = (value: unknown) =>
      typeof value === 'object' && value !== null && 'usedIn' in value && 'generated' in value && 'category' in value;
    const [result] = await g.library.searchSource('polyhaven', '');
    const outputs: unknown[] = [
      await g.library.source('polyhaven'),
      await g.library.searchSource('ambientcg', ''),
      await g.library.download(result.id),
      await g.library.checkLink('polyhaven.com/a/x'),
      await g.library.fetchLink('polyhaven.com/a/granite_flamed_grey'),
      await g.library.byHandFiles(),
      await g.library.fileByHand({ fileName: 'walnut_crown_cut_4k.zip', sourceId: 'cosmos', otherSourceName: null, licence: 'Chaos Cosmos licence', account: null, kind: 'material' }),
      await g.library.holdingItem('hold-01'),
      await g.library.setHoldingLicenceNote('hold-06', { source: 'Poliigon', licence: 'Poliigon standard licence', account: null, date: NOW.toISOString() }),
      await g.library.folders(),
      await g.library.linkFolder('F:\\Scans'),
    ];
    for (const out of outputs) {
      const list = Array.isArray(out) ? out : [out];
      for (const value of list) expect(isLibraryItem(value)).toBe(false);
    }
  });

  it('LB13 an address in capitals, with a trailing path or with www. resolves to the same Source', async () => {
    const g = fresh();
    for (const address of [
      'POLYHAVEN.COM/A/TRAVERTINE_SLAB',
      'polyhaven.com/a/travertine_slab/?dl=1#maps',
      'www.polyhaven.com/a/travertine_slab',
      'HTTPS://WWW.PolyHaven.com:443/a/travertine_slab',
      'polyhaven.com.',
    ]) {
      const check = await g.library.checkLink(address);
      expect(check.sourceId).toBe('polyhaven');
      expect(check.allowed).toBe(true);
    }
  });

  it('LB14 a host that only ends with, or starts with, a Source\'s host is unknown-source', async () => {
    const g = fresh();
    for (const address of ['notpolyhaven.com/a/x', 'polyhaven.com.example.org/a/x', 'polyhaven.com@example.org/a/x', 'example.org/polyhaven.com']) {
      const check = await g.library.checkLink(address);
      expect(check.sourceId).toBeNull();
      expect(check.allowed).toBe(false);
      const error = await rejection(g.library.fetchLink(address));
      expect(error.code).toBe('unknown-source');
    }
  });

  it('LB15 a Sketchfab link while another Sketchfab item is checking is one-at-a-time; an Open download is not blocked', async () => {
    const g = fresh(40);
    const results = await g.library.searchSource('sketchfab', '');
    const first = await g.library.download(results[0].id, { artistPresent: true });
    expect(first.state).toBe('checking');
    const error = await rejection(g.library.fetchLink('sketchfab.com/3d-models/city-bicycle', { artistPresent: true }));
    expect(error.code).toBe('one-at-a-time');
    const noArtist = await rejection(g.library.fetchLink('sketchfab.com/3d-models/city-bicycle'));
    expect(noArtist.code).toBe('artist-must-be-present');
    const [open] = await g.library.searchSource('ambientcg', 'terrazzo');
    const openItem = await g.library.download(open.id);
    expect(openItem.origin).toBe('by-itself');
    const openLink = await g.library.fetchLink('ambientcg.com/view?id=Fabric062', {});
    expect(openLink.origin).toBe('pasted-link');
    await wait(80);
  });

  it('LB16 after discard, the same file can be filed by hand again and is a new Holding item', async () => {
    const g = fresh();
    const input = { fileName: 'acacia_tree_young.fbx', sourceId: 'cosmos', otherSourceName: null, licence: 'Chaos Cosmos licence', account: 'Studio account', kind: 'asset' as const };
    const first = await g.library.fileByHand(input);
    await g.library.discard(first.id);
    const second = await g.library.fileByHand(input);
    expect(second.id).not.toBe(first.id);
    expect(second.fileName).toBe(first.fileName);
    expect(await holdingOf(g, second.id)).toBeDefined();
    expect((await rejection(g.library.holdingItem(first.id))).code).toBe('not-found');
  });
});
