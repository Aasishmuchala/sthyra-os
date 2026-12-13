// Library sources (T10), on member `library`: the Sources in detail, searching and downloading from them,
// pasted links, filing a download by hand, one Holding Folder item in detail, and the linked Library folders.
// Everything from outside enters through the Holding Folder: no method here returns a Library item, and only
// `library.fileIntoLibrary` (rule HF) moves a checked file with a complete Licence Note into the Library.

import type { LibrarySourcesMethods } from '../../client';
import type {
  ByHandInput,
  Connector,
  HoldingCheck,
  HoldingItem,
  HoldingItemDetail,
  LibraryFolder,
  LicenceNote,
  LinkCheck,
  SourceDetail,
  SourceResult,
} from '../../types';
import type { Kernel } from '../kernel';
import { makeClock } from '../data/clock';
import {
  seedByHandFiles,
  seedHoldingFacts,
  seedLibraryFolders,
  seedSourceExtras,
  seedSourceResults,
  type ByHandFileSeed,
  type SourceExtra,
  type SourceResultSeed,
} from '../data/librarySources';

type Fact = HoldingItemDetail['facts'][number];

interface AreaState {
  extras: Record<string, SourceExtra>;
  results: SourceResultSeed[];
  byHand: ByHandFileSeed[];
  folders: LibraryFolder[];
  /** What the checks found, per Holding item. Shown once the item's own checks have run. */
  facts: Record<string, Fact[]>;
  /** Holding items made here, with the file they hold, so their checks can settle and re-run. */
  made: Record<string, { fileName: string; settled: boolean }>;
}

const SCRIPTS_CHECK = 'Opened with embedded scripts blocked';
const NEEDS_MAX = 'Needs 3ds Max. It runs when a scene is attached.';
const UNKNOWN_SOURCE = 'This address is not a Source Sthyra OS knows. Download it yourself, then file it by hand.';
const KNOWN_TYPES: Record<string, string> = {
  zip: 'ZIP of texture maps, as expected',
  rar: 'RAR of texture maps, as expected',
  max: '3ds Max scene',
  fbx: 'FBX scene',
  obj: 'OBJ model',
  glb: 'glTF model',
  gltf: 'glTF model',
  jpg: 'JPEG picture',
  png: 'PNG picture',
  exr: 'OpenEXR picture',
  tif: 'TIFF picture',
};
const DEFAULT_LICENCE: Record<string, string> = {
  polyhaven: 'CC0, free for any use',
  ambientcg: 'CC0, free for any use',
  sketchfab: 'CC BY 4.0',
};

const extensionOf = (fileName: string) => (fileName.includes('.') ? fileName.split('.').pop()!.toLowerCase() : '');
const isMaxScene = (fileName: string) => extensionOf(fileName) === 'max';
const squash = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * The host of a pasted address, typed with or without a scheme: lower case, without credentials, port,
 * a leading "www." or a trailing dot. Null when there is no host to read.
 */
export function hostOf(address: string): string | null {
  let rest = address.trim().toLowerCase();
  rest = rest.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/^\/\//, '');
  rest = rest.split(/[/?#\\]/)[0];
  const at = rest.lastIndexOf('@');
  if (at >= 0) rest = rest.slice(at + 1);
  rest = rest.replace(/:\d*$/, '').replace(/\.+$/, '');
  if (rest.startsWith('www.')) rest = rest.slice(4);
  return /^[a-z0-9.-]+$/.test(rest) && rest.includes('.') ? rest : null;
}

/** The parts of an address after the host that may name the asset: path segments and query values. */
function namesIn(address: string): string[] {
  const rest = address.trim().replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
  const slash = rest.search(/[/?#]/);
  if (slash < 0) return [];
  const tail = rest.slice(slash);
  const [pathPart, query = ''] = tail.split('#')[0].split('?');
  const segments = pathPart.split('/').filter(Boolean);
  const values = query.split('&').map((pair) => pair.split('=')[1] ?? '');
  return [...segments.reverse(), ...values].map(decodeOrRaw).filter((s) => squash(s).length >= 4);
}

/** A segment with its escapes read, or as typed when an escape is broken ("oak_100%"). */
function decodeOrRaw(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export function createLibrarySources(k: Kernel): LibrarySourcesMethods {
  const c = makeClock(k.clock());
  const area = k.area<AreaState>('librarySources', () => ({
    extras: seedSourceExtras(c),
    results: seedSourceResults(),
    byHand: seedByHandFiles(),
    folders: seedLibraryFolders(c),
    facts: seedHoldingFacts(),
    made: {},
  }));
  const applyStepMs = k.options.applyStepMs ?? 700;

  // ---------- Sources ----------

  const connectorOf = (sourceId: string): Connector => {
    const connector = k.state.connectors.find((x) => x.id === sourceId && x.sourceClass !== null);
    if (!connector) k.fail('not-found', `There is no Source ${sourceId}.`);
    return connector!;
  };

  const detailOf = (connector: Connector): SourceDetail => {
    const extra = area.extras[connector.id] ?? {
      route: 'Not recorded',
      licence: 'Not recorded',
      account: null,
      termsReadAt: null,
      whyThisClass: 'Not recorded',
      hosts: [],
      fetches: 'by-a-person' as const,
    };
    return {
      id: connector.id,
      name: connector.name,
      sourceClass: connector.sourceClass!,
      state: connector.state === 'not-connected' ? 'signed-out' : connector.state,
      stateText: connector.stateText,
      itemCount: k.state.library.filter((i) => i.sourceId === connector.id).length,
      ...extra,
    };
  };

  /** Whether a program may fetch from this Source now; the Guard's refusal when it may not. */
  const fetchProblem = (connector: Connector): { code: 'no-official-route' | 'connector-unavailable'; reason: string } | null => {
    if (connector.sourceClass === 'by-hand' || connector.state === 'waiting-written-answer') {
      return {
        code: 'no-official-route',
        reason: `${connector.name} has no official route for programs. Download it yourself, then file it by hand.`,
      };
    }
    if (connector.sourceClass === 'account' && connector.state !== 'signed-in') {
      return {
        code: 'connector-unavailable',
        reason: `${connector.name} is signed out. Sign in from the Hub, then ask again.`,
      };
    }
    return null;
  };

  const requireFetch = (connector: Connector, artistPresent: boolean | undefined) => {
    const problem = fetchProblem(connector);
    if (problem) k.fail(problem.code, problem.reason);
    if (connector.sourceClass === 'account') {
      if (artistPresent !== true) {
        k.fail(
          'artist-must-be-present',
          `${connector.name} is an Account Source: one asset at a time, with you present. Say you are here and that this is the one asset you want.`,
        );
      }
      const waiting = k.state.holding.find((h) => h.sourceId === connector.id && h.state === 'checking');
      if (waiting) {
        k.fail(
          'one-at-a-time',
          `${waiting.fileName} from ${connector.name} is still being checked. ${connector.name} gives one asset at a time; ask again when its checks finish.`,
        );
      }
    }
  };

  const resultView = (r: SourceResultSeed): SourceResult => ({
    id: r.id,
    sourceId: r.sourceId,
    name: r.name,
    kind: r.kind,
    media: r.media,
    licence: r.licence,
    detail: r.detail,
    sizeBytes: r.sizeBytes,
    inLibrary:
      r.seededInLibrary || k.state.library.some((i) => i.sourceId === r.sourceId && (i.name === r.name || i.name === r.fileName)),
  });

  const sourceForHost = (host: string): Connector | null => {
    for (const connector of k.state.connectors) {
      if (connector.sourceClass === null) continue;
      const hosts = area.extras[connector.id]?.hosts ?? [];
      if (hosts.some((h) => host === h || host.endsWith(`.${h}`))) return connector;
    }
    return null;
  };

  const readLink = (address: string): { check: LinkCheck; connector: Connector | null } => {
    const trimmed = address.trim();
    if (!trimmed) k.fail('invalid-input', 'Paste an address first.');
    const host = hostOf(trimmed);
    const connector = host ? sourceForHost(host) : null;
    if (!connector) {
      return {
        connector: null,
        check: { address: trimmed, sourceId: null, sourceName: null, sourceClass: null, allowed: false, reason: UNKNOWN_SOURCE },
      };
    }
    const problem = fetchProblem(connector);
    const reason = problem
      ? problem.reason
      : connector.sourceClass === 'open'
        ? `${connector.name} is an Open Source. Sthyra OS may fetch this by itself, into the Holding Folder.`
        : `${connector.name} is an Account Source. Sthyra OS fetches it on the studio's account, one asset at a time, with you present.`;
    return {
      connector,
      check: {
        address: trimmed,
        sourceId: connector.id,
        sourceName: connector.name,
        sourceClass: connector.sourceClass,
        allowed: problem === null,
        reason,
      },
    };
  };

  // ---------- the Holding Folder's checks ----------

  const maxConnected = () =>
    k.state.maxRunning &&
    k.state.maxWindows.some((w) => w.attachedToProjectId !== null && w.state === 'connected' && k.state.projects.some((p) => p.id === w.attachedToProjectId && p.attachedScene));

  const kindCheck = (kind: HoldingItem['kind']) => (kind === 'asset' ? 'Asset checks' : 'Maps and resolution');

  const startingChecks = (fileName: string, kind: HoldingItem['kind']): HoldingCheck[] => [
    { name: 'File type', state: 'running', detail: null },
    { name: 'Virus scan', state: 'waiting', detail: null },
    isMaxScene(fileName)
      ? { name: SCRIPTS_CHECK, state: 'waiting', detail: null }
      : { name: SCRIPTS_CHECK, state: 'not-needed', detail: 'Not a scene file' },
    { name: kindCheck(kind), state: 'waiting', detail: null },
  ];

  const overall = (checks: HoldingCheck[]): HoldingItem['state'] =>
    checks.some((x) => x.state === 'failed')
      ? 'failed'
      : checks.every((x) => x.state === 'passed' || x.state === 'not-needed')
        ? 'passed'
        : 'checking';

  /** Runs every check that can run now. A scene file's checks wait for 3ds Max. */
  const settle = (holdingId: string) => {
    const item = k.state.holding.find((h) => h.id === holdingId);
    const made = area.made[holdingId];
    if (!item || !made) return;
    const ext = extensionOf(made.fileName);
    const typeText = KNOWN_TYPES[ext];
    const facts = area.facts[holdingId] ?? [];
    const worth = facts.filter((f) => f.flag === 'warning').length;
    const connected = maxConnected();
    item.checks = item.checks.map((check): HoldingCheck => {
      if (check.state === 'not-needed') return check;
      if (!typeText) {
        return check.name === 'File type'
          ? {
              ...check,
              state: 'failed',
              detail: `A .${ext || 'unknown'} file is not a material or an asset. The Library does not take it; it can only be discarded.`,
            }
          : { ...check, state: 'waiting', detail: 'Not run: the file type check failed.' };
      }
      switch (check.name) {
        case 'File type':
          return { ...check, state: 'passed', detail: typeText };
        case 'Virus scan':
          return { ...check, state: 'passed', detail: 'Nothing found' };
        case SCRIPTS_CHECK:
          return connected
            ? { ...check, state: 'passed', detail: 'Opened in a background 3ds Max with embedded scripts blocked. None found.' }
            : { ...check, state: 'waiting', detail: NEEDS_MAX };
        case 'Asset checks':
          if (isMaxScene(made.fileName) && !connected) return { ...check, state: 'waiting', detail: NEEDS_MAX };
          return { ...check, state: 'passed', detail: worth > 0 ? `Done. ${worth} worth knowing; see the facts.` : 'Done. Nothing worth knowing.' };
        case 'Maps and resolution':
          return {
            ...check,
            state: 'passed',
            detail: worth > 0 ? `Done. ${facts.find((f) => f.flag === 'warning')!.value}.` : 'Done. Every map is present.',
          };
        default:
          return check;
      }
    });
    item.state = overall(item.checks);
    made.settled = true;
    k.store.emit(['library']);
  };

  /** A checking item whose checks waited on 3ds Max runs them once a scene is attached. */
  const resumeWaiting = () => {
    if (!maxConnected()) return;
    for (const [id, made] of Object.entries(area.made)) {
      const item = k.state.holding.find((h) => h.id === id);
      if (made.settled && item && item.state === 'checking' && item.checks.some((x) => x.state === 'waiting' && x.detail === NEEDS_MAX)) {
        settle(id);
      }
    }
  };
  k.store.subscribe((event) => {
    if (event.topic === 'max') resumeWaiting();
  });

  const receive = (input: {
    fileName: string;
    sizeBytes: number;
    kind: HoldingItem['kind'];
    sourceId: string;
    sourceName: string;
    origin: HoldingItem['origin'];
    licenceNote: LicenceNote;
    facts: Fact[];
  }): HoldingItem => {
    const item: HoldingItem = {
      id: k.store.nextId('other', 'hold'),
      fileName: input.fileName,
      sourceId: input.sourceId,
      sourceName: input.sourceName,
      arrivedAt: k.now(),
      sizeBytes: input.sizeBytes,
      kind: input.kind,
      checks: startingChecks(input.fileName, input.kind),
      state: 'checking',
      licenceNote: input.licenceNote,
      origin: input.origin,
    };
    k.state.holding.unshift(item);
    area.facts[item.id] = input.facts;
    area.made[item.id] = { fileName: input.fileName, settled: false };
    if (applyStepMs > 0) setTimeout(() => settle(item.id), applyStepMs);
    else settle(item.id);
    k.store.emit(['library']);
    return item;
  };

  const fromResult = (r: SourceResultSeed, connector: Connector, origin: HoldingItem['origin']): HoldingItem =>
    receive({
      fileName: r.fileName,
      sizeBytes: r.sizeBytes,
      kind: r.kind,
      sourceId: connector.id,
      sourceName: connector.name,
      origin,
      licenceNote: {
        source: connector.name,
        licence: r.licence,
        account: connector.sourceClass === 'account' ? (area.extras[connector.id]?.account ?? null) : null,
        date: k.now(),
      },
      facts: r.facts,
    });

  const holdingOf = (holdingId: string): HoldingItem => {
    const item = k.state.holding.find((h) => h.id === holdingId);
    if (!item) k.fail('not-found', `There is no Holding Folder item ${holdingId}.`);
    return item!;
  };

  const needsMax = (item: HoldingItem, name: string) =>
    /^Opened with/.test(name) || name === 'Polygon count' || (name === 'Asset checks' && isMaxScene(item.fileName));

  const factsVisible = (item: HoldingItem): boolean => {
    if (!area.made[item.id]) return true;
    const own = item.checks.find((x) => x.name === kindCheck(item.kind));
    return own?.state === 'passed';
  };

  // ---------- folders ----------

  const storageOf = (path: string): LibraryFolder['storage'] => {
    if (path.startsWith('\\\\') || path.startsWith('//')) return 'nas';
    const drive = /^([a-z]):/i.exec(path)?.[1]?.toUpperCase();
    return drive && drive >= 'E' ? 'external-drive' : 'workstation';
  };

  const labelOf = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

  return {
    source: (sourceId) => k.reply(() => detailOf(connectorOf(sourceId))),

    searchSource: (sourceId, text) =>
      k.reply(() => {
        const connector = connectorOf(sourceId);
        const problem = fetchProblem(connector);
        if (problem) k.fail(problem.code, problem.reason);
        const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
        return area.results
          .filter((r) => r.sourceId === sourceId)
          .filter((r) => words.every((w) => [r.name, r.detail, r.fileName].join(' ').toLowerCase().includes(w)))
          .map(resultView);
      }),

    download: (resultId, options) =>
      k.reply(() => {
        const result = area.results.find((r) => r.id === resultId);
        if (!result) k.fail('not-found', `There is no search result ${resultId}.`);
        const connector = connectorOf(result!.sourceId);
        requireFetch(connector, options?.artistPresent);
        return fromResult(result!, connector, connector.sourceClass === 'account' ? 'one-at-a-time' : 'by-itself');
      }),

    checkLink: (address) => k.reply(() => readLink(address).check),

    fetchLink: (address, options) =>
      k.reply(() => {
        const { connector } = readLink(address);
        if (!connector) k.fail('unknown-source', UNKNOWN_SOURCE);
        requireFetch(connector!, options?.artistPresent);
        const names = namesIn(address).map(squash);
        const known = area.results.find(
          (r) =>
            r.sourceId === connector!.id &&
            names.some((n) => squash(r.name) === n || squash(r.fileName.replace(/\.[^.]+$/, '')).startsWith(n)),
        );
        if (known) return fromResult(known, connector!, 'pasted-link');
        const slug = (namesIn(address)[0] ?? 'download').replace(/[^A-Za-z0-9_-]/g, '_');
        const kind: HoldingItem['kind'] = connector!.sourceClass === 'account' ? 'asset' : 'material';
        return receive({
          fileName: kind === 'asset' ? `${slug}.fbx` : `${slug}.zip`,
          sizeBytes: 24 * 1024 * 1024,
          kind,
          sourceId: connector!.id,
          sourceName: connector!.name,
          origin: 'pasted-link',
          licenceNote: {
            source: connector!.name,
            licence: DEFAULT_LICENCE[connector!.id] ?? area.extras[connector!.id]?.licence ?? '',
            account: connector!.sourceClass === 'account' ? (area.extras[connector!.id]?.account ?? null) : null,
            date: k.now(),
          },
          facts:
            kind === 'asset'
              ? [
                  { label: 'Polygons', value: '31,000', flag: 'ok' },
                  { label: 'Largest texture', value: '2048 × 2048', flag: 'ok' },
                  { label: 'Scale', value: 'Millimetres, as expected', flag: 'ok' },
                  { label: 'Format', value: 'FBX 2020', flag: 'ok' },
                  { label: 'Proxy present', value: 'No; small enough without one', flag: 'ok' },
                  { label: 'Renderer fit', value: 'Converts cleanly to V-Ray 7', flag: 'ok' },
                ]
              : [
                  { label: 'Maps', value: 'Colour, roughness, normal', flag: 'ok' },
                  { label: 'Resolution', value: '2048 × 2048', flag: 'ok' },
                ],
        });
      }),

    byHandFiles: () => k.reply(() => area.byHand.map(({ fileName, sizeBytes, kind }) => ({ fileName, sizeBytes, kind }))),

    fileByHand: (input: ByHandInput) =>
      k.reply(() => {
        const file = area.byHand.find((f) => f.fileName === input.fileName);
        if (!file) k.fail('invalid-input', 'Choose a downloaded file first.');
        const licence = input.licence.trim();
        if (!licence) k.fail('invalid-input', 'Write the licence the file came with.');
        let sourceId: string;
        let sourceName: string;
        if (input.sourceId) {
          const connector = k.state.connectors.find((x) => x.id === input.sourceId && x.sourceClass !== null);
          if (!connector) k.fail('invalid-input', 'Choose a Source from the list, or name another Source.');
          sourceId = connector!.id;
          sourceName = connector!.name;
        } else {
          const other = input.otherSourceName?.trim() ?? '';
          if (!other) k.fail('invalid-input', 'Say where the file came from: choose a Source, or name another Source.');
          sourceId = 'other';
          sourceName = other;
        }
        const account = input.account?.trim() || null;
        return receive({
          fileName: file!.fileName,
          sizeBytes: file!.sizeBytes,
          kind: input.kind,
          sourceId,
          sourceName,
          origin: 'by-hand',
          licenceNote: { source: sourceName, licence, account, date: k.now() },
          facts: file!.facts,
        });
      }),

    holdingItem: (holdingId) =>
      k.reply((): HoldingItemDetail => {
        resumeWaiting();
        const item = holdingOf(holdingId);
        const connected = maxConnected();
        return {
          ...item,
          facts: factsVisible(item) ? (area.facts[item.id] ?? []) : [],
          checkDetail: item.checks.map((check) => {
            const max = needsMax(item, check.name);
            const waitsForMax = max && check.state === 'waiting' && !connected && area.made[item.id] !== undefined;
            return { name: check.name, state: check.state, detail: waitsForMax ? NEEDS_MAX : check.detail, needsMax: max };
          }),
        };
      }),

    setHoldingLicenceNote: (holdingId, note) =>
      k.reply(() => {
        const item = holdingOf(holdingId);
        item.licenceNote = {
          source: note.source.trim(),
          licence: note.licence.trim(),
          account: note.account?.trim() || null,
          date: note.date || k.now(),
        };
        k.store.emit(['library']);
        return item;
      }),

    folders: () => k.reply(() => area.folders),

    linkFolder: (path) =>
      k.reply(() => {
        const trimmed = path.trim();
        if (!trimmed) k.fail('invalid-input', 'Choose a folder to link.');
        if (area.folders.some((f) => f.path.toLowerCase() === trimmed.toLowerCase())) {
          k.fail('invalid-state', `${trimmed} is already linked.`);
        }
        const folder: LibraryFolder = {
          id: k.store.nextId('other', 'lf'),
          path: trimmed,
          label: labelOf(trimmed),
          storage: storageOf(trimmed),
          state: 'indexing',
          itemCount: 0,
          indexedAt: null,
          progress: 0,
        };
        area.folders.push(folder);
        k.store.emit(['library']);
        return folder;
      }),

    unlinkFolder: (folderId) =>
      k.reply(() => {
        if (!area.folders.some((f) => f.id === folderId)) k.fail('not-found', `There is no linked folder ${folderId}.`);
        area.folders = area.folders.filter((f) => f.id !== folderId);
        k.store.emit(['library']);
      }),
  };
}
