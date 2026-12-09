// The Hub: Max Plugins (detected, never installed), Extensions and Connectors.

import type { ChangeKind, Connector, Extension, ExtensionCommand, ExtensionRun, Level, MaxPlugin } from '../../types';
import type { Clock } from './clock';

export function seedMaxPlugins(): MaxPlugin[] {
  return [
    { id: 'vray', name: 'V-Ray', vendor: 'Chaos', version: '7.10.02', detected: true, neededBy: ['MatForge', 'MaxGaffer', 'MaxSlim'], satisfied: true, note: null },
    { id: 'forest-pack', name: 'Forest Pack', vendor: 'iToo Software', version: '8.2.1', detected: true, neededBy: ['MaxSlim'], satisfied: false, note: 'MaxSlim needs Forest Pack 9.0 or later' },
    { id: 'railclone', name: 'RailClone', vendor: 'iToo Software', version: '7.1.0', detected: true, neededBy: [], satisfied: true, note: null },
    { id: 'phoenix', name: 'Phoenix', vendor: 'Chaos', version: '5.30.00', detected: true, neededBy: [], satisfied: true, note: null },
    { id: 'tyflow', name: 'tyFlow', vendor: 'tyFlow', version: '1.118', detected: true, neededBy: ['MaxOptimizer'], satisfied: true, note: null },
    { id: 'chaos-scatter', name: 'Chaos Scatter', vendor: 'Chaos', version: '7.0.1', detected: true, neededBy: [], satisfied: true, note: null },
    { id: 'corona', name: 'Corona', vendor: 'Chaos', version: null, detected: false, neededBy: [], satisfied: false, note: 'Not installed on this workstation' },
  ];
}

/** Every Change-level command declares what it alters; a command that uses a Connector names it. */
const cmd = (
  id: string,
  level: Level,
  description: string,
  extra: { paid?: boolean; changeKind?: ChangeKind; connectorId?: string; priceCents?: number } = {},
): ExtensionCommand => ({
  id,
  name: id,
  level,
  description,
  paid: extra.paid ?? false,
  ...(extra.changeKind ? { changeKind: extra.changeKind } : {}),
  ...(extra.connectorId ? { connectorId: extra.connectorId } : {}),
  ...(extra.priceCents ? { priceCents: extra.priceCents } : {}),
});

export function seedExtensions(c: Clock): Extension[] {
  const run = (
    id: string,
    at: string,
    commandName: string,
    projectName: string,
    outcome: ExtensionRun['outcome'],
    durationSec: number,
    message: string | null = null,
  ): ExtensionRun => ({ id, at, commandName, projectName, outcome, durationSec, message });

  return [
    {
      id: 'matforge',
      name: 'MatForge',
      version: '0.9.4',
      summary: 'Builds V-Ray materials from a reference photo and finds the closest one in the Library.',
      enabled: true,
      needs: ['V-Ray 7', '3ds Max 2026'],
      outsideServices: ['Higgsfield'],
      dataLeaving: 'The reference photo, on Cloud Allowed Projects only',
      commands: [
        cmd('build-from-photo', 'add', 'Build a new material from a reference photo.', { paid: true, connectorId: 'higgsfield', priceCents: 35 }),
        cmd('find-closest', 'look', 'Find the closest material in the Library to a photo.'),
        cmd('assign', 'change', 'Assign a material to the given objects.', { changeKind: 'assign-material' }),
      ],
      recentRuns: [
        run('run-0901', c.min(14), 'build-from-photo', 'Trifecta Veranza', 'succeeded', 1320),
        run('run-0899', c.d(1), 'find-closest', 'Alder Court', 'succeeded', 18),
        run('run-0896', c.d(2), 'build-from-photo', 'Alder Court', 'failed', 240, 'The photo was too small: 640 × 480. MatForge needs at least 1600 px on the short side.'),
      ],
    },
    {
      id: 'maxslim',
      name: 'MaxSlim',
      version: '1.3.0',
      summary: 'Reports what makes a scene heavy and slims it in one approved step.',
      enabled: true,
      needs: ['3ds Max 2026', 'Forest Pack 9.0 or later'],
      outsideServices: [],
      dataLeaving: 'Nothing',
      commands: [
        cmd('report', 'look', 'Report the heaviest objects, maps and modifiers.'),
        cmd('slim-scene', 'change', 'Instance duplicates, resize oversized maps and collapse unused modifiers.', { changeKind: 'reshape' }),
      ],
      recentRuns: [
        run('run-0898', c.d(1), 'report', 'Trifecta Veranza', 'succeeded', 95),
        run('run-0880', c.d(6), 'report', 'Birchfield House', 'succeeded', 41),
      ],
    },
    {
      id: 'maxoptimizer',
      name: 'MaxOptimizer',
      version: '2.0.1',
      summary: 'Audits a scene and turns heavy repeated objects into proxies.',
      enabled: true,
      needs: ['V-Ray 7', 'tyFlow'],
      outsideServices: [],
      dataLeaving: 'Nothing',
      commands: [
        cmd('audit', 'look', 'Audit the scene for heavy geometry and repeated objects.'),
        cmd('make-proxies', 'change', 'Replace repeated heavy objects with V-Ray proxies.', { changeKind: 'reshape' }),
      ],
      recentRuns: [
        run('run-0890', c.d(3), 'audit', 'Alder Court', 'succeeded', 130),
        run('run-0887', c.d(4), 'make-proxies', 'Alder Court', 'succeeded', 610),
      ],
    },
    {
      id: 'maxrescue',
      name: 'MaxRescue',
      version: '0.6.2',
      summary: 'Finds where a heavy scene spends its memory and reduces it.',
      enabled: false,
      needs: ['3ds Max 2026'],
      outsideServices: [],
      dataLeaving: 'Nothing',
      commands: [
        cmd('memory-report', 'look', 'Report memory use by object, map and modifier.'),
        cmd('reduce-memory', 'change', 'Reduce memory without changing what renders.', { changeKind: 'reshape' }),
      ],
      recentRuns: [
        run('run-0861', c.d(12), 'memory-report', 'Trifecta Veranza', 'succeeded', 210),
        run('run-0858', c.d(12), 'reduce-memory', 'Trifecta Veranza', 'failed', 905, 'Max stopped responding at 71%. The step was undone.'),
      ],
    },
    {
      id: 'maxgaffer',
      name: 'MaxGaffer',
      version: '0.9.3',
      summary: 'Matches a camera\'s lighting to a reference picture.',
      enabled: true,
      needs: ['V-Ray 7'],
      outsideServices: [],
      dataLeaving: 'Nothing',
      commands: [
        cmd('scenario-board', 'look', 'Show lighting scenarios for a camera side by side.'),
        cmd('seed-dome', 'add', 'Add a dome light seeded from a reference sky.'),
        cmd('match-camera', 'change', 'Change the lights so a camera matches a reference.', { changeKind: 'transform' }),
      ],
      recentRuns: [
        run('run-0895', c.d(2), 'scenario-board', 'Alder Court', 'succeeded', 75),
        run('run-0893', c.d(2), 'seed-dome', 'Alder Court', 'succeeded', 22),
        run('run-0870', c.d(8), 'match-camera', 'Birchfield House', 'succeeded', 180),
      ],
    },
    {
      id: 'maxdirector',
      name: 'MaxDirector',
      version: '0.4.0',
      summary: 'Proposes camera positions and shots for a scene.',
      enabled: false,
      needs: ['3ds Max 2026'],
      outsideServices: [],
      dataLeaving: 'Nothing',
      commands: [
        cmd('propose-shots', 'look', 'Propose camera positions for a shot list.'),
        cmd('create-camera', 'add', 'Create a proposed camera on a Sthyra layer.'),
      ],
      recentRuns: [
        run('run-0850', c.d(15), 'propose-shots', 'Alder Court', 'succeeded', 64),
        run('run-0849', c.d(15), 'create-camera', 'Alder Court', 'succeeded', 6),
      ],
    },
  ];
}

export function seedConnectors(): Connector[] {
  const picturesOut = 'Renders and reference pictures, on Cloud Allowed Projects only';
  const handDownload = 'Nothing. A person downloads; Sthyra OS files the download';
  return [
    { id: 'polyhaven', name: 'Poly Haven', sourceClass: 'open', state: 'ready', stateText: 'No sign-in needed', dataSentOut: 'Search words only', sendsPictures: false, availableOnNda: false, canSignIn: false, spendCents: 0 },
    { id: 'ambientcg', name: 'ambientCG', sourceClass: 'open', state: 'ready', stateText: 'No sign-in needed', dataSentOut: 'Search words only', sendsPictures: false, availableOnNda: false, canSignIn: false, spendCents: 0 },
    { id: 'sketchfab', name: 'Sketchfab', sourceClass: 'account', state: 'signed-in', stateText: 'Studio account', dataSentOut: 'Search words; one asset at a time with the artist present', sendsPictures: false, availableOnNda: false, canSignIn: true, spendCents: 0 },
    { id: 'poliigon', name: 'Poliigon', sourceClass: 'by-hand', state: 'waiting-written-answer', stateText: 'Waiting for a written answer', dataSentOut: handDownload, sendsPictures: false, availableOnNda: false, canSignIn: false, spendCents: 0 },
    { id: 'cosmos', name: 'Chaos Cosmos', sourceClass: 'by-hand', state: 'waiting-written-answer', stateText: 'Waiting for a written answer', dataSentOut: handDownload, sendsPictures: false, availableOnNda: false, canSignIn: false, spendCents: 0 },
    { id: 'higgsfield', name: 'Higgsfield', sourceClass: null, state: 'signed-in', stateText: 'Signed in', dataSentOut: picturesOut, sendsPictures: true, availableOnNda: false, canSignIn: true, spendCents: 2635 + 6075 },
    { id: 'runway', name: 'Runway', sourceClass: null, state: 'signed-out', stateText: 'Fallback. Not signed in', dataSentOut: picturesOut, sendsPictures: true, availableOnNda: false, canSignIn: true, spendCents: 0 },
    { id: 'desk', name: 'Sthyra Desk', sourceClass: null, state: 'signed-in', stateText: 'Signed in', dataSentOut: 'Reads clients, tasks and deadlines. Sends nothing about scenes', sendsPictures: false, availableOnNda: true, canSignIn: true, spendCents: 0 },
    { id: 'render-manager', name: 'Render manager', sourceClass: null, state: 'not-connected', stateText: 'Not connected', dataSentOut: 'Nothing yet', sendsPictures: false, availableOnNda: true, canSignIn: false, spendCents: 0 },
  ];
}
