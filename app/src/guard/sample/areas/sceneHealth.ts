// Scene health (T5), on member `scene`: checks of the Attached Scene, fixes one at a time, the files the scene
// depends on, and drawing revisions. A check is a Look: it reads the scene and changes nothing. A fix is a request
// sent through `k.submit`, so the Locked Set, Extension and 3ds Max rules apply unchanged; the finding then follows
// its Change. Drawings never change the scene.

import type { SceneHealthMethods } from '../../client';
import type {
  ActionRequest,
  Change,
  ChangeItem,
  DrawingDifferenceState,
  DrawingRevision,
  Finding,
  FindingGroup,
  FindingSeverity,
  RelinkItem,
  RequestOutcome,
  SceneCheck,
  SceneCheckKind,
  SceneDependency,
} from '../../types';
import { makeClock } from '../data/clock';
import {
  DEFAULT_NAMED,
  MEMORY_ESTIMATES,
  RENDER_SIZE,
  OUTPUT_FOLDERS,
  seedDependencies,
  seedDrawings,
  type SeedDependency,
} from '../data/sceneHealth';
import { SET_ASIDE_LAYER } from '../rules';
import type { Kernel } from '../kernel';

const KINDS: SceneCheckKind[] = ['health', 'pre-render', 'standards'];
const KIND_TEXT: Record<SceneCheckKind, string> = {
  health: 'the scene health check',
  'pre-render': 'the pre-render check',
  standards: 'the studio standards check',
};
const DIFFERENCE_STATES: DrawingDifferenceState[] = ['open', 'noted', 'handled'];
const PROXY_SHAPE = 'V-Ray proxy of one source mesh';

/** How a finding's fix is sent. */
type FixSpec =
  | { kind: 'relink'; items: RelinkItem[]; title: string }
  | { kind: 'render-setting'; property: string; before: string; after: string; title: string }
  | { kind: 'request'; request: Omit<ActionRequest, 'projectId'> };

/** A finding as a check produces it, before it is numbered. */
interface Draft {
  key: string;
  group: FindingGroup;
  severity: FindingSeverity;
  title: string;
  detail: string;
  objectNames: string[];
  fix: Finding['fix'];
  spec: FixSpec | null;
}

interface StoredFinding extends Finding {
  key: string;
  spec: FixSpec | null;
}

interface StoredCheck extends Omit<SceneCheck, 'findings' | 'passes'> {
  findings: StoredFinding[];
}

interface AreaState {
  counter: number;
  checks: StoredCheck[];
  dependencies: SeedDependency[];
  /** Relink Changes in the order made: an applied one sets those files' paths. */
  relinks: { changeId: string; projectId: string; items: { id: string; before: string; after: string }[] }[];
  /** Render-setting Changes made by a fix. */
  settings: { changeId: string; projectId: string; property: string }[];
  drawings: DrawingRevision[];
  /** What a person decided on a finding, carried to the next run of the same check. */
  carried: Record<string, { ignoredNote: string | null; changeId: string | null }>;
}

const applied = (change: Change | undefined) => change?.state === 'awaiting-verdict' || change?.state === 'kept';
const pending = (change: Change | undefined) => change?.state === 'awaiting-approval' || change?.state === 'applying';

function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export function createSceneHealth(k: Kernel): SceneHealthMethods {
  const clock = makeClock(k.clock());

  const area = k.area<AreaState>('sceneHealth', () => {
    const dependencies = seedDependencies();
    for (const d of dependencies) {
      if (d.material) d.usedBy = k.objects(d.projectId).filter((o) => o.props.Material === d.material).length;
    }
    return { counter: 0, checks: [], dependencies, relinks: [], settings: [], drawings: seedDrawings(clock), carried: {} };
  });

  const changeOf = (id: string | null): Change | undefined => (id ? k.state.changes.find((c) => c.id === id) : undefined);

  // ---- Dependencies: a file's state follows the latest applied relink of it

  const dependencyView = (d: SeedDependency): SceneDependency => {
    let path = d.path;
    let state = d.state;
    let suggestedPath = d.suggestedPath;
    for (const relink of area.relinks) {
      const item = relink.items.find((i) => i.id === d.id);
      if (item && applied(changeOf(relink.changeId))) {
        path = item.after;
        state = 'found';
        suggestedPath = null;
      }
    }
    const { material: _material, ...rest } = d;
    return { ...rest, path, state, suggestedPath };
  };

  const dependenciesOf = (projectId: string) => area.dependencies.filter((d) => d.projectId === projectId).map(dependencyView);

  const settingFixed = (projectId: string, property: string) =>
    area.settings.some((s) => s.projectId === projectId && s.property === property && applied(changeOf(s.changeId)));

  // ---- What each check finds, read from the scene as it is now

  const extensionName = (id: string) => k.state.extensions.find((e) => e.id === id)?.name ?? id;
  const namesWith = (projectId: string, test: (o: ReturnType<Kernel['objects']>[number]) => boolean) =>
    k.objects(projectId).filter(test);

  const missingFileDrafts = (projectId: string): Draft[] =>
    dependenciesOf(projectId).flatMap((d): Draft[] => {
      const seed = area.dependencies.find((s) => s.id === d.id)!;
      const objectsUsing = seed.material ? namesWith(projectId, (o) => o.props.Material === seed.material).map((o) => o.name) : [];
      const relink: FixSpec | null = d.suggestedPath
        ? { kind: 'relink', items: [{ id: d.id, newPath: d.suggestedPath }], title: `Relink ${d.fileName}` }
        : null;
      if (d.state === 'missing') {
        return [
          {
            key: `missing:${d.id}`,
            group: 'missing-files',
            severity: 'problem',
            title: `${d.fileName} is missing`,
            detail: d.suggestedPath
              ? `Not found at ${d.path}. A file with the same name is in the Project folder: ${d.suggestedPath}.`
              : `Not found at ${d.path}.`,
            objectNames: objectsUsing,
            fix: relink ? { label: 'Relink to the copy in the Project folder', level: 'change', extensionName: null } : null,
            spec: relink,
          },
        ];
      }
      if (d.state === 'drive-offline') {
        const drive = d.path.slice(0, 2);
        return [
          {
            key: `offline:${d.id}`,
            group: 'broken-paths',
            severity: 'warning',
            title: `${d.fileName} is on drive ${drive}, which is not connected`,
            detail: `Used by ${d.usedBy} scattered objects. ${d.suggestedPath ? `A copy is in the Project folder: ${d.suggestedPath}.` : ''}`.trim(),
            objectNames: objectsUsing,
            fix: relink ? { label: 'Relink to the copy in the Project folder', level: 'change', extensionName: null } : null,
            spec: relink,
          },
        ];
      }
      return [];
    });

  const memoryDraft = (projectId: string): Draft[] => {
    const gb = MEMORY_ESTIMATES[projectId];
    if (gb === undefined) return [];
    // Workstation memory, against the Pool's workstations (not their graphics cards), as Render plans it.
    const short = k.state.pool.filter((ws) => ws.memoryGb < gb);
    return [
      {
        key: 'memory',
        group: 'memory',
        severity: 'note',
        title: `About ${gb} GB of workstation memory for the heaviest camera at ${RENDER_SIZE(projectId)}`,
        detail:
          short.length > 0
            ? `${joinNames(short.map((ws) => ws.name))} ${short.length === 1 ? 'has' : 'have'} ${short[0].memoryGb} GB and cannot take it; the other workstations in the Pool can.`
            : 'Every workstation in the Pool can take it.',
        objectNames: [],
        fix: null,
        spec: null,
      },
    ];
  };

  const lightOffDraft = (projectId: string): Draft[] => {
    const off = namesWith(projectId, (o) => o.name === 'Light_Facade_Wash_03').map((o) => o.name);
    if (off.length === 0) return [];
    return [
      {
        key: 'light-off',
        group: 'lights',
        severity: 'note',
        title: 'Light_Facade_Wash_03 is switched off',
        detail: 'It may be off on purpose. Nothing renders from it.',
        objectNames: off,
        fix: null,
        spec: null,
      },
    ];
  };

  const healthDrafts = (projectId: string): Draft[] => {
    if (projectId !== 'veranza') return memoryDraft(projectId);
    const proxyFix = (label: string): Finding['fix'] => ({ label, level: 'change', extensionName: extensionName('maxoptimizer') });
    const notProxy = (o: { props: Record<string, string> }) => o.props.Shape !== PROXY_SHAPE;
    const core = namesWith(projectId, (o) => o.name === 'Tower_Core_Shell' && notProxy(o));
    const louvres = namesWith(projectId, (o) => o.name.startsWith('Canopy_Louvre_') && notProxy(o));
    const glass = namesWith(projectId, (o) => o.props.Material === 'Glass_Low_Iron');
    const barriers = namesWith(projectId, (o) => o.name.startsWith('Site_Barrier_') && o.layer !== SET_ASIDE_LAYER);
    const drafts: Draft[] = [...missingFileDrafts(projectId)];
    if (core.length > 0) {
      drafts.push({
        key: 'heavy:core',
        group: 'heavy-objects',
        severity: 'warning',
        title: 'Tower_Core_Shell has 2.4 million faces',
        detail: 'It is the heaviest single object in the scene. MaxOptimizer would replace it with a V-Ray proxy.',
        objectNames: core.map((o) => o.name),
        fix: proxyFix('Make a V-Ray proxy'),
        spec: {
          kind: 'request',
          request: {
            role: 'technical',
            requestKind: 'extension-command',
            action: 'maxoptimizer.make-proxies',
            objectIds: core.map((o) => o.id),
            groupName: 'Tower_Core_Shell',
            values: { shape: PROXY_SHAPE, title: 'Make a V-Ray proxy of Tower_Core_Shell' },
          },
        },
      });
    }
    if (louvres.length > 0) {
      drafts.push({
        key: 'heavy:louvres',
        group: 'heavy-objects',
        severity: 'warning',
        title: `${louvres.length} canopy louvres are separate copies of one heavy object`,
        detail: 'Each holds its own 180,000 faces. As V-Ray proxies of one mesh they would render the same and load in a fraction of the memory.',
        objectNames: louvres.map((o) => o.name),
        fix: proxyFix('Make them V-Ray proxies of one mesh'),
        spec: {
          kind: 'request',
          request: {
            role: 'technical',
            requestKind: 'extension-command',
            action: 'maxoptimizer.make-proxies',
            objectIds: louvres.map((o) => o.id),
            groupName: 'Canopy louvres',
            values: { shape: PROXY_SHAPE, title: `Make ${louvres.length} canopy louvres V-Ray proxies of one mesh` },
          },
        },
      });
    }
    if (glass.length > 0) {
      drafts.push({
        key: 'material:glass',
        group: 'materials',
        severity: 'warning',
        title: 'Glass_Low_Iron uses a refraction setting V-Ray 7 does not accept',
        detail: 'V-Ray 7 renders it as black glass. Ask the Material Role in Chat for a replacement material.',
        objectNames: glass.map((o) => o.name),
        fix: null,
        spec: null,
      });
    }
    if (barriers.length > 0) {
      drafts.push({
        key: 'unused:barriers',
        group: 'layers',
        severity: 'warning',
        title: `${barriers.length} site barriers are hidden and seen by no camera`,
        detail: `They sit on SITE_Temporary and still load with the scene. Set aside, they stay in the file on ${SET_ASIDE_LAYER} and can be brought back.`,
        objectNames: barriers.map((o) => o.name),
        fix: { label: 'Set them aside', level: 'change', extensionName: null },
        spec: {
          kind: 'request',
          request: {
            role: 'technical',
            requestKind: 'typed-action',
            action: 'object.set-aside',
            objectIds: barriers.map((o) => o.id),
            groupName: 'Site barriers',
            values: { title: `Set ${barriers.length} site barriers aside` },
          },
        },
      });
    }
    return [...drafts, ...memoryDraft(projectId), ...lightOffDraft(projectId)];
  };

  const preRenderDrafts = (projectId: string): Draft[] => {
    if (projectId !== 'veranza') return memoryDraft(projectId);
    const drafts: Draft[] = [];
    const output = OUTPUT_FOLDERS[projectId];
    if (output && !settingFixed(projectId, 'Output folder')) {
      drafts.push({
        key: 'output-folder',
        group: 'render-output',
        severity: 'problem',
        title: "The output folder is the previous version's",
        detail: `Frames would be written to ${output.wrong}, among the v13 renders, not to ${output.right}.`,
        objectNames: [],
        fix: { label: 'Point the output at the v14 folder', level: 'change', extensionName: null },
        spec: {
          kind: 'render-setting',
          property: 'Output folder',
          before: output.wrong,
          after: output.right,
          title: 'Point the render output at the v14 folder',
        },
      });
    }
    drafts.push({
      key: 'render-elements',
      group: 'render-elements',
      severity: 'warning',
      title: 'Cryptomatte and Z-depth are switched off',
      detail: 'The EXR would have no masks or depth pass for compositing.',
      objectNames: [],
      fix: null,
      spec: null,
    });
    const missing = dependenciesOf(projectId).filter((d) => d.state === 'missing');
    if (missing.length > 0) {
      drafts.push({
        key: 'missing-files',
        group: 'missing-files',
        severity: 'warning',
        title: missing.length === 1 ? 'One texture is still missing' : `${missing.length} textures are still missing`,
        detail: `${joinNames(missing.map((d) => d.fileName))}. V-Ray renders those materials without them. Relink them under Files.`,
        objectNames: [],
        fix: null,
        spec: null,
      });
    }
    drafts.push(...memoryDraft(projectId), ...lightOffDraft(projectId));
    drafts.push({
      key: 'resolution',
      group: 'render-output',
      severity: 'note',
      title: `Ten cameras are set to render at ${RENDER_SIZE(projectId)}, as 16-bit EXR`,
      detail: 'The same size and format as the v13 renders.',
      objectNames: [],
      fix: null,
      spec: null,
    });
    return drafts;
  };

  const standardsDrafts = (projectId: string): Draft[] => {
    const enabled = (id: string) => k.state.standards.find((s) => s.id === id && s.enabled);
    const drafts: Draft[] = [];
    const naming = enabled('std-01');
    const defaults = DEFAULT_NAMED[projectId] ?? [];
    if (naming && defaults.length > 0) {
      drafts.push({
        key: 'std-01',
        group: 'naming',
        severity: 'warning',
        title: `${defaults.length === 1 ? 'One object keeps' : `${defaults.length} objects keep`} the name 3ds Max gave it`,
        detail: `Standard: ${naming.text}`,
        objectNames: defaults,
        fix: null,
        spec: null,
      });
    }
    const layers = enabled('std-03');
    if (layers && projectId === 'veranza') {
      drafts.push({
        key: 'std-03',
        group: 'layers',
        severity: 'warning',
        title: 'The site plan drawing sits on layer 0',
        detail: `Standard: ${layers.text}`,
        objectNames: ['Veranza_Site_Plan'],
        fix: null,
        spec: null,
      });
    }
    const gamma = enabled('std-06');
    if (gamma && !settingFixed(projectId, 'Output gamma')) {
      drafts.push({
        key: 'std-06',
        group: 'render-output',
        severity: 'warning',
        title: 'Output gamma is 1.0',
        detail: `Standard: ${gamma.text}`,
        objectNames: [],
        fix: { label: 'Set output gamma to 2.2', level: 'change', extensionName: null },
        spec: { kind: 'render-setting', property: 'Output gamma', before: '1.0', after: '2.2', title: 'Set output gamma to 2.2' },
      });
    }
    const maps = enabled('std-07');
    if (maps && projectId === 'veranza') {
      drafts.push({
        key: 'std-07',
        group: 'broken-paths',
        severity: 'note',
        title: "Two textures are outside the Project's Maps folder",
        detail: `Standard: ${maps.text} Travertine_Veranza_01_diffuse.jpg and Glass_Low_Iron_tint.png are in the Library instead.`,
        objectNames: [],
        fix: null,
        spec: null,
      });
    }
    const proxies = enabled('std-08');
    if (proxies && projectId === 'veranza') {
      drafts.push({
        key: 'std-08',
        group: 'broken-paths',
        severity: 'warning',
        title: "Veranza_Entourage_Trees.vrmesh is outside the Project's Proxies folder",
        detail: `Standard: ${proxies.text}`,
        objectNames: [],
        fix: null,
        spec: null,
      });
    }
    return drafts;
  };

  const DRAFTS: Record<SceneCheckKind, (projectId: string) => Draft[]> = {
    health: healthDrafts,
    'pre-render': preRenderDrafts,
    standards: standardsDrafts,
  };

  // ---- Checks and findings as they read now

  const carryKey = (projectId: string, kind: SceneCheckKind, key: string) => `${projectId}|${kind}|${key}`;

  /** A finding's state follows its Change: waiting is fix-waiting, applied is fixed, rejected or reversed is open. */
  const settle = (check: StoredCheck, f: StoredFinding): void => {
    if (f.ignoredNote !== null) {
      f.state = 'ignored';
      return;
    }
    const change = changeOf(f.changeId);
    if (pending(change)) f.state = 'fix-waiting';
    else if (applied(change)) f.state = 'fixed';
    else {
      f.state = 'open';
      if (f.changeId) {
        f.changeId = null;
        delete area.carried[carryKey(check.projectId, check.kind, f.key)];
      }
    }
  };

  const checkView = (check: StoredCheck): SceneCheck => {
    for (const f of check.findings) settle(check, f);
    const findings: Finding[] = check.findings.map(({ key: _key, spec: _spec, ...f }) => f);
    const passes = !findings.some((f) => f.severity === 'problem' && (f.state === 'open' || f.state === 'fix-waiting'));
    return { ...check, findings, passes };
  };

  const latest = (projectId: string, kind: SceneCheckKind): StoredCheck | undefined =>
    area.checks.filter((c) => c.projectId === projectId && c.kind === kind).at(-1);

  const makeCheck = (projectId: string, kind: SceneCheckKind, sceneFileName: string, ranAt: string): StoredCheck => {
    area.counter += 1;
    const id = `chk-${String(area.counter).padStart(4, '0')}`;
    const findings = DRAFTS[kind](projectId).map((d, i): StoredFinding => {
      const carried = area.carried[carryKey(projectId, kind, d.key)];
      const keepChange = carried?.changeId && pending(changeOf(carried.changeId)) ? carried.changeId : null;
      return {
        id: `${id}-f${String(i + 1).padStart(2, '0')}`,
        checkId: id,
        group: d.group,
        severity: d.severity,
        title: d.title,
        detail: d.detail,
        objectNames: d.objectNames,
        fix: d.fix,
        state: 'open',
        changeId: keepChange,
        ignoredNote: carried?.ignoredNote ?? null,
        key: d.key,
        spec: d.spec,
      };
    });
    const check: StoredCheck = {
      id,
      projectId,
      sceneFileName,
      kind,
      ranAt,
      findings,
      memoryEstimateGb: kind === 'standards' ? null : (MEMORY_ESTIMATES[projectId] ?? null),
    };
    area.checks.push(check);
    return check;
  };

  // The seeded run: Veranza's scene health, 40 minutes ago.
  if (area.checks.length === 0) {
    const veranza = k.state.projects.find((p) => p.id === 'veranza');
    if (veranza?.attachedScene) makeCheck('veranza', 'health', veranza.attachedScene.fileName, clock.min(40));
  }

  const findFinding = (findingId: string): { check: StoredCheck; finding: StoredFinding } => {
    for (const check of area.checks) {
      const finding = check.findings.find((f) => f.id === findingId);
      if (finding) return { check, finding };
    }
    return k.fail('not-found', `There is no finding ${findingId}.`);
  };

  // ---- Sending a fix or a relink through the Guard

  /** After a relink or render-setting Change is made, its items name the files or the setting, not scene objects. */
  const sendRelink = (projectId: string, items: RelinkItem[], title: string): RequestOutcome => {
    const deps = dependenciesOf(projectId);
    const rows = items.map((item) => {
      const dep = deps.find((d) => d.id === item.id)!;
      return { id: dep.id, fileName: dep.fileName, before: dep.path, after: item.newPath.trim() };
    });
    const outcome = k.submit({
      projectId,
      role: 'technical',
      requestKind: 'typed-action',
      action: 'paths.relink',
      groupName: rows.length === 1 ? rows[0].fileName : `${rows.length} files`,
      values: { title, path: rows[0].after },
    });
    if (outcome.status === 'awaiting-decision' || outcome.status === 'applied-under-standing-approval') {
      const change = k.change(outcome.changeId);
      change.items = rows.map(
        (r): ChangeItem => ({ objectId: r.id, objectName: r.fileName, property: 'Path', before: r.before, after: r.after, locked: false }),
      );
      change.group = { name: change.group.name, objectIds: rows.map((r) => r.id) };
      area.relinks.push({ changeId: change.id, projectId, items: rows.map(({ id, before, after }) => ({ id, before, after })) });
      k.store.emit(['changes', 'conversation', 'scene'], projectId);
    }
    return outcome;
  };

  const sendSetting = (projectId: string, spec: Extract<FixSpec, { kind: 'render-setting' }>): RequestOutcome => {
    const outcome = k.submit({
      projectId,
      role: 'rendering',
      requestKind: 'typed-action',
      action: 'render-settings.change',
      groupName: 'Render settings',
      values: { title: spec.title, property: spec.property, value: spec.after },
    });
    if (outcome.status === 'awaiting-decision' || outcome.status === 'applied-under-standing-approval') {
      const change = k.change(outcome.changeId);
      change.items = [
        { objectId: 'render-settings', objectName: 'Render settings', property: spec.property, before: spec.before, after: spec.after, locked: false },
      ];
      area.settings.push({ changeId: change.id, projectId, property: spec.property });
      k.store.emit(['changes', 'conversation', 'scene'], projectId);
    }
    return outcome;
  };

  /** A difference's lock mark is read from the scene table now. */
  const drawingView = (d: DrawingRevision): DrawingRevision => ({
    ...d,
    differences: d.differences.map((x) => {
      const object = k.objects(d.projectId).find((o) => o.name === x.objectName);
      return object ? { ...x, locked: object.locked } : x;
    }),
  });

  const validKind = (kind: SceneCheckKind) => {
    if (!KINDS.includes(kind)) k.fail('invalid-input', `${String(kind)} is not a scene check.`);
  };

  return {
    checks: (projectId) =>
      k.reply(() => {
        k.project(projectId);
        return KINDS.map((kind) => latest(projectId, kind))
          .filter((c): c is StoredCheck => Boolean(c))
          .map(checkView);
      }),

    runCheck: (projectId, kind) =>
      k.reply(() => {
        const project = k.requireNotArchived(projectId);
        validKind(kind);
        if (!project.attachedScene) {
          k.fail('invalid-state', `${project.name} has no Attached Scene. Attach an open 3ds Max scene first, then check it.`);
        }
        k.requireMax(projectId);
        const check = makeCheck(projectId, kind, project.attachedScene!.fileName, k.now());
        const person = k.person();
        k.store.appendHistory({
          projectId,
          kind: 'request',
          summary: `${person.name} ran ${KIND_TEXT[kind]} on ${check.sceneFileName}: ${check.findings.length === 1 ? 'one finding' : `${check.findings.length} findings`}.`,
          person: person.name,
          role: null,
          level: 'look',
        });
        k.store.emit(['scene', 'history'], projectId);
        return checkView(check);
      }),

    fix: (findingId) =>
      k.reply(() => {
        const { check, finding } = findFinding(findingId);
        k.requireNotArchived(check.projectId);
        settle(check, finding);
        if (finding.state !== 'open') k.fail('invalid-state', `"${finding.title}" is not open, so it has no fix to send.`);
        if (!finding.fix || !finding.spec) k.fail('invalid-state', `"${finding.title}" has no fix. Ask in Chat instead.`);
        const spec = finding.spec!;
        const outcome =
          spec.kind === 'relink'
            ? sendRelink(check.projectId, spec.items, spec.title)
            : spec.kind === 'render-setting'
              ? sendSetting(check.projectId, spec)
              : k.submit({ ...spec.request, projectId: check.projectId });
        if (outcome.status === 'awaiting-decision' || outcome.status === 'applied-under-standing-approval') {
          finding.changeId = outcome.changeId;
          area.carried[carryKey(check.projectId, check.kind, finding.key)] = { ignoredNote: null, changeId: outcome.changeId };
        }
        k.store.emit(['scene'], check.projectId);
        return outcome;
      }),

    ignore: (findingId, note) =>
      k.reply(() => {
        const { check, finding } = findFinding(findingId);
        k.requireNotArchived(check.projectId);
        if (note !== undefined && note !== null && typeof note !== 'string') k.fail('invalid-input', 'Write why this finding is ignored, as text.');
        const text = (note ?? '').trim();
        if (!text) k.fail('invalid-input', 'Write why this finding is ignored.');
        settle(check, finding);
        if (finding.state !== 'open') k.fail('invalid-state', `"${finding.title}" is not open, so it cannot be ignored.`);
        finding.ignoredNote = text;
        area.carried[carryKey(check.projectId, check.kind, finding.key)] = { ignoredNote: text, changeId: null };
        k.store.emit(['scene'], check.projectId);
        return checkView(check).findings.find((f) => f.id === findingId)!;
      }),

    dependencies: (projectId) =>
      k.reply(() => {
        k.project(projectId);
        return dependenciesOf(projectId);
      }),

    relink: (projectId, items) =>
      k.reply(() => {
        const project = k.requireNotArchived(projectId);
        if (!Array.isArray(items) || items.length === 0) k.fail('invalid-input', 'Choose at least one file to relink.');
        if (items.some((item) => !item || typeof item.id !== 'string' || (item.newPath !== undefined && typeof item.newPath !== 'string'))) {
          k.fail('invalid-input', 'Give each file to relink and its new path as text.');
        }
        const deps = dependenciesOf(projectId);
        for (const item of items) {
          const dep = deps.find((d) => d.id === item.id);
          if (!dep) k.fail('not-found', `${project.name}'s scene does not depend on a file with the id ${item.id}.`);
          if (!(item.newPath ?? '').trim()) k.fail('invalid-input', `Type the new path for ${dep!.fileName}.`);
        }
        const title = items.length === 1 ? `Relink ${deps.find((d) => d.id === items[0].id)!.fileName}` : `Relink ${items.length} files`;
        return sendRelink(projectId, items, title);
      }),

    drawings: (projectId) =>
      k.reply(() => {
        k.project(projectId);
        return area.drawings.filter((d) => d.projectId === projectId).map(drawingView);
      }),

    setDrawingDifferenceState: (differenceId, state) =>
      k.reply(() => {
        if (!DIFFERENCE_STATES.includes(state)) k.fail('invalid-input', `${String(state)} is not a state for a drawing difference.`);
        const revision = area.drawings.find((d) => d.differences.some((x) => x.id === differenceId));
        if (!revision) k.fail('not-found', `There is no drawing difference ${differenceId}.`);
        k.requireNotArchived(revision!.projectId);
        const difference = revision!.differences.find((x) => x.id === differenceId)!;
        difference.state = state;
        k.store.emit(['scene'], revision!.projectId);
        return drawingView(revision!);
      }),
  };
}
