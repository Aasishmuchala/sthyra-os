// Library items (T11), on member `library`: an item's maps and facts, a Licence Note written for an item whose
// source is unknown, promoting a Generated Asset, using an item in a scene, and search by one's own picture.
// Using an item in a scene always goes through `k.submit`, so the Locked Set, NDA, cap and Max rules apply unchanged.

import type { LibraryItemsMethods } from '../../client';
import type { LibraryItem, LibraryItemDetail, LibraryMatch, RequestOutcome } from '../../types';
import type { Kernel } from '../kernel';
import { ITEM_EXTRAS, OWN_PICTURE_MATCHES, type ItemExtra } from '../data/libraryItems';

const ASSET_LAYER = 'Sthyra_Assets';
const RESOLUTION_ORDER = ['1K', '2K', '4K', '8K'];

interface ItemsArea {
  promoted: Record<string, { by: string; at: string }>;
  /** Which Library item a material Change came from, so the item's "Used in" follows the Change. */
  changeItem: Record<string, string>;
}

export function createLibraryItems(k: Kernel): LibraryItemsMethods {
  const area = () => k.area<ItemsArea>('libraryItems', () => ({ promoted: {}, changeItem: {} }));

  const item = (itemId: string): LibraryItem => {
    const found = k.state.library.find((i) => i.id === itemId);
    if (!found) k.fail('not-found', `There is no Library item ${itemId}.`);
    return found!;
  };

  const markUsed = (libraryItem: LibraryItem, projectName: string) => {
    if (libraryItem.usedIn.includes(projectName)) return;
    libraryItem.usedIn.push(projectName);
    k.store.emit(['library']);
  };

  // A material applied through its Change counts as used once the Change has been applied.
  k.onChange((change) => {
    const itemId = area().changeItem[change.id];
    if (!itemId || (change.state !== 'awaiting-verdict' && change.state !== 'kept')) return;
    const libraryItem = k.state.library.find((i) => i.id === itemId);
    const project = k.state.projects.find((p) => p.id === change.projectId);
    if (libraryItem && project) markUsed(libraryItem, project.name);
  });

  /** An item filed after the seed has no recorded maps or facts: what the Holding Folder checked stands. */
  const extraOf = (libraryItem: LibraryItem): ItemExtra =>
    ITEM_EXTRAS[libraryItem.id] ?? {
      folderPath: `L:\\Library\\${libraryItem.kind === 'material' ? 'Materials' : 'Assets'}\\Filed\\${fileSafe(libraryItem.name)}`,
      maps: [],
      facts: [],
    };

  const detail = (libraryItem: LibraryItem): LibraryItemDetail => {
    const extra = extraOf(libraryItem);
    const maps = libraryItem.kind === 'material' ? (extra.maps ?? []) : [];
    const facts = libraryItem.kind === 'asset' ? (extra.facts ?? []) : [];
    const incomplete = [...maps.filter((m) => !m.present).map((m) => `No ${m.name.toLowerCase()} map`)];
    const largest = maps
      .filter((m) => m.present)
      .map((m) => RESOLUTION_ORDER.indexOf(m.resolution))
      .reduce((a, b) => Math.max(a, b), -1);
    if (maps.length > 0 && largest === 0) incomplete.push('Largest map is 1K');
    incomplete.push(...(extra.incomplete ?? []));
    const promoted = area().promoted[libraryItem.id] ?? null;
    return {
      ...libraryItem,
      maps,
      facts,
      incomplete,
      folderPath: extra.folderPath,
      promotedBy: promoted?.by ?? null,
      promotedAt: promoted?.at ?? null,
    };
  };

  // The list carries what is incomplete about each item, so a screen needs no detail per item to mark it.
  for (const libraryItem of k.state.library) libraryItem.incomplete = detail(libraryItem).incomplete;

  return {
    itemDetail: (itemId) => k.reply(() => detail(item(itemId))),

    writeLicenceNote: (itemId, note) =>
      k.reply(() => {
        const libraryItem = item(itemId);
        if (libraryItem.licenceNote) {
          k.fail('invalid-state', `${libraryItem.name} already has a Licence Note. It is written once.`);
        }
        const source = note.source?.trim() ?? '';
        const licence = note.licence?.trim() ?? '';
        if (!source || !licence) k.fail('invalid-input', 'A Licence Note needs where it came from and its licence.');
        const account = note.account?.trim() || null;
        libraryItem.licenceNote = { source, licence, account, date: note.date?.trim() || k.now() };
        k.store.emit(['library']);
        return libraryItem;
      }),

    promoteGenerated: (itemId) =>
      k.reply(() => {
        const libraryItem = item(itemId);
        if (!libraryItem.generated) k.fail('invalid-state', `${libraryItem.name} is not a Generated Asset.`);
        if (area().promoted[itemId]) k.fail('invalid-state', `${libraryItem.name} has already been promoted.`);
        area().promoted[itemId] = { by: k.person().name, at: k.now() };
        k.store.emit(['library']);
        return detail(libraryItem);
      }),

    useInScene: (itemId, projectId, options = {}) =>
      k.reply((): RequestOutcome => {
        const libraryItem = item(itemId);
        const project = k.project(projectId);
        const placing = options.placing ?? 'background';
        if (placing !== 'background' && placing !== 'foreground') k.fail('invalid-input', 'Place an asset in the background or the foreground.');

        if (libraryItem.kind === 'material') {
          const names = k.state.maxStatus[projectId]?.selection.names ?? [];
          if (project.attachedScene && names.length === 0) {
            k.fail('invalid-state', `Nothing is selected in ${project.attachedScene.fileName}.`);
          }
          const objects = k.objects(projectId);
          const objectIds = names.map((name) => objects.find((o) => o.name === name)?.id ?? name);
          const outcome = k.submit({
            projectId,
            role: 'material',
            requestKind: 'typed-action',
            action: 'material.assign',
            objectIds,
            groupName: names.length === 1 ? undefined : 'The selection',
            values: { material: libraryItem.name },
          });
          if (outcome.status === 'awaiting-decision' || outcome.status === 'applied-under-standing-approval') {
            area().changeItem[outcome.changeId] = libraryItem.id;
            if (outcome.status === 'applied-under-standing-approval') markUsed(libraryItem, project.name);
          }
          return outcome;
        }

        if (libraryItem.generated && placing === 'foreground' && !area().promoted[itemId]) {
          k.fail(
            'generated-asset-not-promoted',
            `${libraryItem.name} is a Generated Asset. It may be placed only in the background until an artist promotes it.`,
          );
        }
        const proxy = Boolean(extraOf(libraryItem).proxy);
        const objectName = `${fileSafe(libraryItem.name)}${proxy ? '_Proxy' : ''}`;
        const outcome = k.submit({
          projectId,
          role: 'asset',
          requestKind: 'typed-action',
          action: 'asset.merge',
          values: { name: objectName },
        });
        if (outcome.status !== 'done') return outcome;
        k.addObjects(projectId, [{ name: objectName, layer: ASSET_LAYER, origin: 'merged-asset', props: { Placing: placing } }]);
        markUsed(libraryItem, project.name);
        k.touch(projectId, `${libraryItem.name} placed on ${ASSET_LAYER}`);
        return {
          ...outcome,
          rows: [
            { label: 'Placed', value: objectName },
            { label: 'Layer', value: ASSET_LAYER },
            { label: 'Placed as', value: proxy ? 'A V-Ray proxy' : 'Geometry' },
            { label: 'Placing', value: placing === 'foreground' ? 'Foreground' : 'Background' },
          ],
        };
      }),

    searchByOwnPicture: (fileName) =>
      k.reply((): LibraryMatch[] => {
        const name = fileName.trim();
        if (!name) k.fail('invalid-input', 'Choose a picture first.');
        // The sample cannot read the picture: its name picks a set. Nothing is sent anywhere and nothing is recorded.
        const set = OWN_PICTURE_MATCHES[hash(name.toLowerCase()) % OWN_PICTURE_MATCHES.length];
        return set
          .map((m) => ({ item: k.state.library.find((i) => i.id === m.itemId), similarity: m.similarity }))
          .filter((m): m is LibraryMatch => Boolean(m.item))
          .sort((a, b) => b.similarity - a.similarity);
      }),
  };
}

/** "Olive tree, mature" becomes "Olive_tree_mature". */
function fileSafe(name: string): string {
  return name
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function hash(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i += 1) h = (h * 31 + text.charCodeAt(i)) >>> 0;
  return h;
}
