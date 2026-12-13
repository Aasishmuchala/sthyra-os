// This runs in the default environment, like export.test.ts: src/test/setup.ts needs a window.
// The pure rules' cross-language cases (plan T4): every export of `sample/rules.ts`, and what the Guard uses from
// `money.ts`, `labels.ts` and `lib/format.ts`, called on fixed inputs (hostile request shapes included). The answers are
// written to `contract/rules-cases.json`; the Python Guard's `core/rules.py` and `core/text.py` must give the same answer
// for every case (`guard/tests/core/test_rules_cases.py`). Without STHYRA_WRITE_CONTRACT=1 the file is only compared.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as rules from '../sample/rules';
import * as money from '../money';
import * as labels from '../labels';
import * as format from '../../lib/format';

const HERE = dirname(fileURLToPath(import.meta.url));
const FILE = join(HERE, '../../../../contract/rules-cases.json');
const WRITE = process.env.STHYRA_WRITE_CONTRACT === '1';

type ModuleName = 'rules' | 'money' | 'labels' | 'format';

const MODULES: Record<ModuleName, Record<string, unknown>> = {
  rules: rules as unknown as Record<string, unknown>,
  money: money as unknown as Record<string, unknown>,
  labels: labels as unknown as Record<string, unknown>,
  format: format as unknown as Record<string, unknown>,
};

/** JavaScript's undefined, where JSON cannot say it: a top-level argument, or what a function returned. */
const UNDEFINED = { $undefined: true } as const;

interface Case {
  module: ModuleName;
  export: string;
  /** The arguments as JSON values. */
  args?: unknown[];
  /** The arguments as JSON text, where the text itself matters: key order, repeated keys, "__proto__", 5.0, 1e400. */
  argsJson?: string;
  result: unknown;
}

const isUndefinedMarker = (v: unknown) =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && Object.keys(v).length === 1 && (v as { $undefined?: unknown }).$undefined === true;

function run(module: ModuleName, name: string, args: unknown[]): unknown {
  const fn = MODULES[module][name];
  if (typeof fn !== 'function') throw new Error(`${module}.${name} is not a function`);
  const out = (fn as (...a: unknown[]) => unknown)(...args);
  return out === undefined ? UNDEFINED : JSON.parse(JSON.stringify(out));
}

function buildCases(): Case[] {
  const cases: Case[] = [];

  /** One call. The function reads its arguments after a trip through JSON text, as the Python side does. */
  const call = (module: ModuleName, name: string, ...args: unknown[]) => {
    const encoded = args.map((a) => (a === undefined ? UNDEFINED : a));
    const read = (JSON.parse(JSON.stringify(encoded)) as unknown[]).map((a) => (isUndefinedMarker(a) ? undefined : a));
    cases.push({ module, export: name, args: encoded, result: run(module, name, read) });
  };
  /** One call on arguments given as JSON text. */
  const callJson = (module: ModuleName, name: string, argsJson: string) => {
    const read = (JSON.parse(argsJson) as unknown[]).map((a) => (isUndefinedMarker(a) ? undefined : a));
    const result = run(module, name, read);
    cases.push({ module, export: name, argsJson, result });
    return result;
  };
  const constant = (module: ModuleName, name: string) => {
    cases.push({ module, export: name, result: JSON.parse(JSON.stringify(MODULES[module][name])) });
  };
  const r = (name: string, ...args: unknown[]) => call('rules', name, ...args);

  // ---------- the tables ----------
  for (const [name, value] of Object.entries(MODULES.rules)) if (typeof value !== 'function') constant('rules', name);

  // ---------- request shapes: checked, then copied for the AI side ----------
  const base = { projectId: 'veranza', role: 'material', requestKind: 'typed-action', action: 'material.assign' };
  const req = (extra: Record<string, unknown> = {}, drop: string[] = []) => {
    const out: Record<string, unknown> = { ...base, ...extra };
    for (const key of drop) delete out[key];
    return JSON.stringify(out);
  };
  const head = '"projectId":"veranza","role":"material","requestKind":"typed-action"';
  const requests: string[] = [
    req(),
    req({
      declaredLevel: 'change',
      groupName: 'Balcony rails',
      objectIds: ['obj-0001', 'obj-0002'],
      values: { material: 'Oak Natural', title: 'A title the AI wrote', property: 'Material' },
      paid: { connectorId: 'higgsfield', amountCents: 35, label: 'One picture', extra: 'dropped' },
      sendsPicture: { connectorId: 'higgsfield', extra: 1 },
      requestedBy: { name: 'Someone', seatId: 'seat-1' },
      unknownField: { deep: true },
    }),
    req({ paid: { connectorId: 'runway', label: 'A film' } }),
    'null',
    '[]',
    '"material.assign"',
    '5',
    'true',
    '{}',
    req({ projectId: 5 }),
    req({ projectId: null }),
    req({}, ['role']),
    req({ role: ['material'] }),
    req({ requestKind: { kind: 'typed-action' } }),
    req({}, ['action']),
    req({ action: false }),
    req({ declaredLevel: null }),
    req({ declaredLevel: 3 }),
    req({ groupName: false }),
    req({ groupName: '' }),
    req({ objectIds: 'obj-0001' }),
    req({ objectIds: { 0: 'obj-0001' } }),
    req({ objectIds: [1] }),
    req({ objectIds: ['obj-0001', null] }),
    req({ objectIds: [['obj-0001']] }),
    req({ objectIds: null }),
    req({ objectIds: [] }),
    req({ values: [] }),
    req({ values: null }),
    req({ values: 'Oak' }),
    req({ values: { material: 5 } }),
    req({ values: { material: 'Oak', other: null } }),
    req({ values: { material: { name: 'Oak' } } }),
    req({ values: { material: true } }),
    req({ values: {} }),
    `{${head},"action":"material.assign","values":{"__proto__":"x","material":"Oak"}}`,
    `{${head},"action":"material.assign","values":{"__proto__":{"material":"Oak"}}}`,
    `{"__proto__":{"projectId":"veranza"},"role":"material","requestKind":"typed-action","action":"scene.summary"}`,
    `{${head},"action":"scene.summary","__proto__":{"values":5}}`,
    `{"projectId":"veranza","projectId":5,"role":"material","requestKind":"typed-action","action":"scene.summary"}`,
    `{"projectId":5,"projectId":"veranza","role":"material","requestKind":"typed-action","action":"scene.summary"}`,
    `{${head},"action":"property.set","values":{"b":"1","10":"x","2":"y","4294967294":"z","4294967295":"w","01":"v","a":"u","title":"t","-1":"m","1.5":"n"}}`,
    `{${head},"action":"material.assign","paid":{"connectorId":"higgsfield","amountCents":5.0,"label":"x"}}`,
    req({ values: { property: 'Bump amount', value: '\ud800', note: 'é中\u{1F600}' } }),
    req({ projectId: '', role: '', requestKind: '', action: '' }),
    req({ requestedBy: 'x' }),
    req({ paid: null }),
    req({ paid: [] }),
    req({ paid: '35' }),
    req({ paid: { connectorId: 'higgsfield', amountCents: '35', label: 'x' } }),
    req({ paid: { connectorId: 'higgsfield', amountCents: true, label: 'x' } }),
    req({ paid: { connectorId: 'higgsfield', amountCents: null, label: 'x' } }),
    req({ paid: { amountCents: 35, label: 'x' } }),
    req({ paid: { connectorId: 'higgsfield', amountCents: 35 } }),
    req({ paid: { connectorId: 'higgsfield', amountCents: -3.5, label: 'x' } }),
    req({ paid: { connectorId: 7, amountCents: 35, label: 'x' } }),
    req({ sendsPicture: 'higgsfield' }),
    req({ sendsPicture: null }),
    req({ sendsPicture: {} }),
    req({ sendsPicture: { connectorId: null } }),
    req({ sendsPicture: { connectorId: 'runway' } }),
  ];
  for (const raw of requests) {
    if (callJson('rules', 'requestShapeProblem', `[${raw}]`) === null) callJson('rules', 'aiSideCopy', `[${raw}]`);
  }
  callJson('rules', 'requestShapeProblem', '[{"$undefined":true}]');

  // ---------- Roles and property names ----------
  for (const role of ['material', 'creative-director', 'Material', '__proto__', 'constructor', 'toString', '', ' material', null, undefined, 5, ['material']]) {
    r('isKnownRole', role);
  }
  for (const role of ['bogus', '', '   ', ' ', null, undefined, 5, 'Material', '\u001c']) r('unknownRoleReason', role);
  const properties = [
    'position',
    '  POSITION ',
    'Position',
    'scale\t',
    'pivot',
    'vertices',
    'layer',
    'MATERIAL',
    'Bump amount',
    '  Bump amount  ',
    ' position﻿',
    '\u001cposition',
    '\u0085position',
    ' Rotation　',
    'posİtion',
    '',
    5,
    null,
    undefined,
    ['Position'],
  ];
  for (const p of properties) r('canonicalProperty', p);
  for (const p of properties) r('writesLockedProperty', p);
  r('writesLockedProperty', 'Shape');
  r('writesLockedProperty', 'Material');

  // ---------- kinds ----------
  const kinds = ['assign-material', 'set-property', 'transform', 'reshape', 'set-aside', 'relink-paths', 'render-settings', 'free-script'];
  for (const k of kinds) r('touchesShape', k);
  for (const k of [...kinds, null]) r('writesNamedProperty', k);
  for (const [a, b] of [
    ['set-property', 'transform'],
    ['transform', 'set-property'],
    ['render-settings', 'set-property'],
    ['set-property', 'render-settings'],
    ['assign-material', 'relink-paths'],
    ['reshape', 'set-aside'],
    ['free-script', 'set-aside'],
    ['set-aside', 'free-script'],
    ['transform', 'transform'],
    ['bogus', 'transform'],
    ['transform', 'bogus'],
  ]) {
    r('strictestKind', a, b);
  }

  // ---------- classification ----------
  const extensions = [
    {
      id: 'matforge',
      name: 'MatForge',
      enabled: true,
      commands: [
        { id: 'build-from-photo', name: 'Build from photo', level: 'add', paid: true, connectorId: 'higgsfield', priceCents: 35 },
        { id: 'find-closest', name: 'Find closest', level: 'look', paid: false },
        { id: 'assign', name: 'Assign', level: 'change', paid: false, changeKind: 'assign-material' },
        { id: 'no-kind', name: 'No kind', level: 'change', paid: false },
        { id: 'empty-kind', name: 'Empty kind', level: 'change', paid: false, changeKind: '' },
      ],
    },
    { id: 'maxslim', name: 'MaxSlim', enabled: false, commands: [{ id: 'slim-scene', name: 'Slim', level: 'change', paid: false, changeKind: 'reshape' }] },
    { id: 'a.b', name: 'Dotted', enabled: true, commands: [{ id: 'c', name: 'C', level: 'look', paid: false }] },
  ];
  const classifyCase = (request: Record<string, unknown>) => callJson('rules', 'classify', JSON.stringify([request, extensions]));
  const typed = (action: unknown) => ({ ...base, requestKind: 'typed-action', action });
  for (const action of [
    'material.assign',
    'viewport.grab',
    'picture.generate',
    'objects.list',
    'free-script.propose',
    'property.set',
    'paths.relink',
    'toString',
    '__proto__',
    'constructor',
    'hasOwnProperty',
    'Material.Assign',
    '',
    'scene.summary ',
    5,
    null,
  ]) {
    classifyCase(typed(action));
  }
  classifyCase({ ...base, requestKind: 'typed-action', action: undefined });
  classifyCase({ ...base, requestKind: 'free-script', action: 'anything' });
  classifyCase({ ...base, requestKind: 'free-script', action: 5 });
  for (const action of [
    'matforge.build-from-photo',
    'matforge.find-closest',
    'matforge.assign',
    'matforge.no-kind',
    'matforge.empty-kind',
    'maxslim.slim-scene',
    'nosuch.cmd',
    'matforge.nosuch',
    'matforge',
    '.assign',
    'matforge.',
    'a.b.c',
    'matforge.assign.extra',
    7,
  ]) {
    classifyCase({ ...base, requestKind: 'extension-command', action });
  }
  for (const requestKind of ['Typed-Action', 5, null, [], {}, ['typed-action'], true, 1.5]) classifyCase({ ...base, requestKind });
  classifyCase({ projectId: 'veranza', role: 'material', action: 'scene.summary' });

  for (const request of [
    typed('files.list'),
    typed('spend.summary'),
    typed('picture.generate'),
    typed('scene.summary'),
    typed(5),
    { ...base, requestKind: 'extension-command', action: 'files.list' },
    { ...base, requestKind: 'free-script', action: 'picture.generate' },
  ]) {
    r('needsScene', request);
  }

  const objects = [{ props: { Material: 'Oak', 'Bump amount': '0.3' } }, { props: { Material: 'Pine', 'Bump amount': '0.5' } }];
  const objectsMissing = [{ props: { 'Bump amount': '1' } }, { props: {} }];
  for (const [p, objs] of [
    ['Position', []],
    ['Material', objects],
    ['Layer', objects],
    ['Shape', []],
    ['Vertices', objects],
    ['Pivot', objects],
    ['Rotation', objects],
    ['Scale', objects],
    ['Bump amount', objects],
    ['Bump amount', objectsMissing],
    ['Bump amount', []],
    ['', objects],
    [undefined, objects],
    [null, objects],
    [5, objects],
    ['position', objects],
    ['__proto__', objects],
    ['constructor', objects],
    ['toString', objects],
    ['Material ', objects],
  ] as [unknown, unknown][]) {
    r('propertyKind', p, objs);
  }

  for (const amount of [
    '1',
    '35',
    '0',
    '-1',
    '1.5',
    '5.0',
    '1e2',
    '4.9999999999999999',
    '9007199254740991',
    '9007199254740992',
    '9007199254740993',
    '1e400',
    '-1e400',
    '-0',
    '-0.0',
    '"35"',
    'true',
    'null',
    '{"$undefined":true}',
    '[35]',
    '{"amountCents":35}',
  ]) {
    callJson('rules', 'isValidAmount', `[${amount}]`);
  }

  // ---------- the Locked Set and Standing Approvals ----------
  const targets = [
    { name: 'Facade_Main', locked: true },
    { name: 'Rail_01', locked: false },
    { name: 'Slab_02', locked: true },
  ];
  for (const k of ['transform', 'assign-material', 'set-aside', 'reshape']) r('lockedSetBlock', k, targets);
  r('lockedSetBlock', 'reshape', []);
  r('lockedWriteBlock', 'set-property', [
    { name: 'Facade_Main', locked: true, property: 'Position' },
    { name: 'Facade_Main', locked: true, property: ' scale ' },
    { name: 'Rail_01', locked: true, property: 'Bump amount' },
    { name: 'Slab_02', locked: false, property: 'Position' },
    { name: 'Door_04', locked: true, property: 'layer' },
  ]);
  r('lockedWriteBlock', 'transform', [
    { name: 'Facade_Main', locked: true, property: 'Material' },
    { name: 'Facade_Main', locked: true, property: 'Material' },
    { name: 'Rail_01', locked: false, property: 'Material' },
  ]);
  r('lockedWriteBlock', 'assign-material', [{ name: 'Facade_Main', locked: true, property: 'Material' }]);
  r('lockedWriteBlock', 'set-property', [{ name: 'Facade_Main', locked: true, property: 5 }]);
  r('lockedWriteBlock', 'render-settings', []);

  r('scopeProperty', []);
  r('scopeProperty', [{ property: 'Material' }, { property: 'Position' }]);
  r('scopeProperty', [{ property: null }]);
  r('scopeProperty', [{}]);
  const scope = { kind: 'assign-material', requestKind: 'typed-action', action: 'material.assign', property: 'Material', objectIds: ['a', 'b', 'c'] };
  for (const change of [
    { ...scope, objectIds: ['a', 'b'] },
    { ...scope, objectIds: ['a', 'd'] },
    { ...scope, objectIds: [] },
    { ...scope, kind: 'set-property' },
    { ...scope, requestKind: 'extension-command' },
    { ...scope, action: 'matforge.assign' },
    { ...scope, property: null },
    { ...scope, property: 'material' },
  ]) {
    r('standingApprovalCovers', scope, change);
  }
  r('standingApprovalCovers', { ...scope, property: null }, { ...scope, property: null, objectIds: ['c'] });
  for (const items of [[], [{ locked: true }, { locked: false }, { locked: true }], [{ locked: false }]]) {
    for (const k of ['free-script', 'set-aside', 'assign-material', 'transform']) r('standingApprovalEligibility', k, items);
  }

  // ---------- sentences ----------
  for (const [id, reason] of [
    ['chg-0147', '3ds Max is busy.'],
    ['chg-0148', '  The scene changed since it was asked for...  '],
    ['chg-0149', 'no full stop'],
    ['chg-0150', '...'],
    ['chg-0151', 'Line one.\n'],
    ['chg-0152', 'Dots inside... then text.'],
    ['chg-0153', 'Ends in a space . '],
  ]) {
    r('putBackText', id, reason);
  }
  r('projectArchivedReason', 'Trifecta Veranza');
  for (const names of [['Facade_Main'], ['Facade_Main', 'Slab_02'], ['Facade_Main', 'Slab_02', 'Door_04'], []]) r('lockedSetReason', names);
  r('ndaReason', 'Alder Court', 'Higgsfield');
  for (const [amount, name, spend, cap] of [
    [35, 'Trifecta Veranza', 47210, 50000],
    [1, 'Alder Court', 0, 100],
    [123456789, 'Birchfield House', 99999, 100000000],
    [0.5, 'Alder Court', 2.5, -250],
  ] as [number, string, number, number][]) {
    r('capReason', amount, name, spend, cap);
  }
  r('unknownActionReason', 'scene.delete');
  for (const kind of ['shell', undefined, null, 5, true, ['a', null, 'b'], {}, 1.5, [], [[1, 2], [3]], 1e21, 0.1]) r('unknownRequestKindReason', kind);
  r('unknownCommandReason', 'matforge.nosuch');
  r('extensionOffReason', 'MaxSlim');
  r('unknownObjectReason', ['obj-9999'], 'Veranza_v12.max');
  r('unknownObjectReason', ['obj-9998', 'obj-9999'], 'Veranza_v12.max');
  r('unknownObjectReason', ['a', 'b', 'c'], 'Alder_v3.max');
  r('unknownPropertyReason', 'Glossiness', ['Rail_01']);
  r('unknownPropertyReason', 'Glossiness', []);
  r('unknownPropertyReason', undefined, ['Rail_01', 'Rail_02']);
  r('unknownPropertyReason', '', []);
  r('unknownPropertyReason', null, ['Rail_01', 'Rail_02', 'Rail_03']);
  for (const id of ['poliigon', null, '']) r('unknownConnectorReason', id);
  const states = ['ready', 'signed-in', 'signed-out', 'waiting-written-answer', 'not-connected', 'bogus'];
  for (const state of states) r('connectorUsable', { state });
  for (const state of states) r('connectorUnavailableReason', { name: 'Poliigon', state });
  r('noSceneReason', 'Alder Court');
  r('notPictureConnectorReason', 'Poliigon');
  r('unpricedCommandReason', 'maxslim.report');
  r('notRenderSettingReason', 'Material');

  // ---------- money ----------
  for (const [spend, amount, cap] of [
    [100, 50, 150],
    [100, 51, 150],
    [0, 0, 0],
  ]) {
    r('exceedsCap', spend, amount, cap);
  }
  for (const [spend, amount, cap] of [
    [0, 80, 100],
    [0, 79, 100],
    [70, 9, 100],
    [70, 10, 100],
    [0, 0, 0],
  ]) {
    r('quoteWarning', spend, amount, cap);
  }

  // ---------- Change titles and states ----------
  for (const k of kinds) r('propertyFor', k, { property: 'Bump amount' });
  r('propertyFor', 'render-settings', undefined);
  r('propertyFor', 'set-property', undefined);
  r('propertyFor', 'set-property', { property: 5 });
  r('propertyFor', 'bogus', { property: 'Bump amount' });
  for (const [k, names, values] of [
    ['assign-material', ['Rail_01', 'Rail_02'], { material: 'Oak Natural' }],
    ['assign-material', ['Rail_01'], undefined],
    ['set-property', ['Rail_01'], { property: 'Bump amount' }],
    ['set-property', ['Rail_01', 'Rail_02', 'Rail_03'], {}],
    ['transform', ['Rail_01'], undefined],
    ['transform', [], undefined],
    ['reshape', ['Rail_01', 'Rail_02'], undefined],
    ['set-aside', ['Rail_01'], undefined],
    ['relink-paths', ['Rail_01', 'Rail_02'], undefined],
    ['render-settings', [], undefined],
    ['free-script', [], { description: 'Rename every light' }],
    ['free-script', [], undefined],
    ['transform', ['Rail_01'], { title: 'A title the person wrote' }],
    ['transform', ['Rail_01'], { title: '' }],
    ['bogus', ['Rail_01'], undefined],
  ] as [string, string[], Record<string, unknown> | undefined][]) {
    r('changeTitle', k, names, values);
  }
  for (const state of ['awaiting-approval', 'applying', 'awaiting-verdict', 'kept', 'reversed', 'rejected', 'bogus']) {
    r('changeActivityText', { title: 'Assign Oak Natural to 3 objects', state });
  }
  const step = { n: 1, text: 'Assign the oak', role: 'material', level: 'change', requestKind: 'typed-action', paid: false, status: 'pending' };
  for (const state of ['ran', 'declined', 'awaiting']) r('planStepStatus', { ...step, quoteId: 'q-0001' }, { state }, undefined);
  r('planStepStatus', { ...step, quoteId: 'q-0001' }, undefined, undefined);
  for (const state of ['awaiting-approval', 'applying', 'awaiting-verdict', 'kept', 'rejected', 'reversed', 'bogus']) {
    r('planStepStatus', { ...step, changeId: 'chg-0001' }, undefined, { state });
  }
  r('planStepStatus', { ...step, changeId: 'chg-0001' }, undefined, undefined);
  r('planStepStatus', { ...step, quoteId: 'q-0001', changeId: 'chg-0001' }, undefined, { state: 'applying' });
  r('planStepStatus', { ...step, quoteId: '', changeId: 'chg-0001' }, { state: 'ran' }, { state: 'kept' });

  // ---------- History search ----------
  const entry = {
    id: 'h-0001',
    seq: 1,
    projectId: 'veranza',
    at: '2026-12-09T09:00:00.000Z',
    kind: 'change-record',
    summary: 'Assigned Oak Natural to 12 objects',
    person: 'Anita Rao',
    role: 'material',
    level: 'change',
    changeId: 'chg-0147',
    costCents: 0,
  };
  const bare = { ...entry, person: null, role: null, changeId: null };
  const greek = { ...entry, summary: 'ΟΔΟΣ İstanbul STRASSE' };
  for (const [e, query] of [
    [entry, undefined],
    [entry, {}],
    [entry, { kinds: [] }],
    [entry, { kinds: ['refusal'] }],
    [entry, { kinds: ['refusal', 'change-record'] }],
    [entry, { role: 'technical' }],
    [entry, { role: 'material' }],
    [entry, { role: '' }],
    [entry, { person: 'Anita Rao' }],
    [entry, { person: 'Someone Else' }],
    [entry, { text: '  OAK  ' }],
    [entry, { text: 'material' }],
    [entry, { text: '0147' }],
    [entry, { text: 'anita' }],
    [entry, { text: 'nothing like it' }],
    [entry, { text: '   ' }],
    [entry, { text: 'oak', kinds: ['refusal'] }],
    [bare, { text: 'null' }],
    [bare, { text: 'material' }],
    [greek, { text: 'ΟΔΟΣ' }],
    [greek, { text: 'οδοσ' }],
    [greek, { text: 'İSTANBUL' }],
    [greek, { text: 'strasse' }],
  ] as [unknown, unknown][]) {
    r('historyMatches', e, query);
  }

  // ---------- ids and fingerprints ----------
  for (const id of ['chg-0147', 'nodash', 'a-b-c', '']) r('idNumber', id);
  for (const [prefix, n] of [
    ['chg', 1],
    ['chg', 147],
    ['rp', 12345],
    ['x', 0],
    ['x', -5],
  ] as [string, number][]) {
    r('padId', prefix, n);
  }
  const props = { Position: '1, 2, 3', Rotation: '0, 0, 90', Scale: '1, 1, 1', Material: 'Oak', Vertices: '4812' };
  const odd = { Position: 'a=b', Shape: 'x|y' };
  for (const p of [props, {}, odd]) r('fingerprintOf', { props: p });
  const fp = rules.fingerprintOf({ props });
  for (const [p, f] of [
    [props, null],
    [props, fp],
    [{ ...props, Position: '1, 2, 4' }, fp],
    [{ ...props, Vertices: '4813' }, fp],
    [{ ...props, Material: 'Pine' }, fp],
    [odd, rules.fingerprintOf({ props: odd })],
    [{}, 'garbage'],
    [{}, ''],
    [{ Position: '1' }, 'Position=1|Position=2'],
  ] as [Record<string, string>, string | null][]) {
    r('fingerprintDifference', { props: p, fingerprint: f });
  }

  // ---------- what the rules use from money.ts, labels.ts and lib/format.ts ----------
  for (const cents of [0, 5, 40, 3840, 100, 123456789, -250, 0.5, 1.5, 2.5, -0.5, -2.5, -0.4, 99.5, 1e21, 999999.999, 12345678901234567]) {
    call('money', 'formatUsd', cents);
  }
  for (const [spend, cap] of [
    [0, 100],
    [79, 100],
    [80, 100],
    [99, 100],
    [100, 100],
    [150, 100],
    [0, 0],
  ]) {
    call('money', 'spendStatus', spend, cap);
  }
  for (const [spend, cap] of [
    [0, 100],
    [50, 200],
    [2999, 10000],
    [1, 3],
    [5, 0],
    [5, -1],
    [10000, 3],
  ]) {
    call('money', 'percentOfCap', spend, cap);
  }
  for (const n of [0, 7, 999, 1000, 4812, 1234567, -1234567, 1234.5, 0.000001, 1e-7, 1e21, 123456789012345680000, -0.5]) {
    call('format', 'formatCount', n);
  }
  for (const args of [
    [1, 'object'],
    [3, 'object'],
    [0, 'object'],
    [2, 'match', 'matches'],
    [1234, 'object'],
    [2, 'object', null],
    [1, 'object', 'objects'],
  ]) {
    call('format', 'plural', ...args);
  }
  for (const bytes of [0, 512, 1023, 1024, 1280, 1536, 2304, 2816, 10342, 1075, 102400, 103372.8, 1048576, 2400000000, 5497558138880, 3377699720527872, -5]) {
    call('format', 'formatBytes', bytes);
  }
  for (const name of [
    'levelLabels',
    'settingLabels',
    'roleLabels',
    'roleOrder',
    'requestKindLabels',
    'changeKindLabels',
    'changeStateLabels',
    'applyStepLabels',
    'strictApplyStepLabels',
    'historyKindLabels',
  ]) {
    constant('labels', name);
  }
  return cases;
}

const ABOUT =
  'Written by app/src/guard/contract/rules-cases.test.ts (npm run contract:export): each case calls one export of the ' +
  'TypeScript rules (sample/rules.ts, or money.ts, labels.ts, lib/format.ts) on `args`, or on the JSON text `argsJson`, ' +
  'and `result` is what it returned, through JSON. A case with neither is a constant. {"$undefined": true} as an ' +
  'argument or a result is JavaScript\'s undefined. guard/tests/core/test_rules_cases.py checks the Python Guard gives ' +
  'the same result for every case.';

describe('rules cases (contract/rules-cases.json)', () => {
  const cases = buildCases();

  it('calls every export of sample/rules.ts', () => {
    const called = new Set(cases.filter((c) => c.module === 'rules').map((c) => c.export));
    const missing = Object.keys(MODULES.rules).filter((name) => !called.has(name));
    expect(missing).toEqual([]);
    const functions = Object.entries(MODULES.rules).filter(([, v]) => typeof v === 'function').map(([name]) => name);
    const withArgs = new Set(cases.filter((c) => c.args !== undefined || c.argsJson !== undefined).map((c) => c.export));
    expect(functions.filter((name) => !withArgs.has(name))).toEqual([]);
  });

  it('has at least 120 calls', () => {
    expect(cases.filter((c) => c.args !== undefined || c.argsJson !== undefined).length).toBeGreaterThanOrEqual(120);
  });

  it('is current', () => {
    const expected = `${JSON.stringify({ about: ABOUT, cases }, null, 2)}\n`;
    const same = existsSync(FILE) && readFileSync(FILE, 'utf8') === expected;
    if (WRITE) {
      if (!same) writeFileSync(FILE, expected);
      return;
    }
    if (!same) throw new Error('contract/rules-cases.json is out of date: run npm run contract:export');
  });
});
