// Keys (never a value of any kind) and the Roles from architecture section 7.

import type { KeyEntry, Level, RoleSetting } from '../../types';
import type { Clock } from './clock';

export function seedKeys(c: Clock): KeyEntry[] {
  return [
    { id: 'key-anthropic', name: 'Anthropic', storage: 'windows-credential-store', present: true, lastUsedAt: c.min(12), usedBy: ['Every Role, for the conversation'] },
    { id: 'key-higgsfield', name: 'Higgsfield', storage: 'windows-credential-store', present: true, lastUsedAt: c.min(36), usedBy: ['The Higgsfield Connector', 'MatForge, to build materials from photos'] },
    { id: 'key-runway', name: 'Runway', storage: 'windows-credential-store', present: false, lastUsedAt: null, usedBy: ['The Runway Connector'] },
    { id: 'key-sketchfab', name: 'Sketchfab', storage: 'windows-credential-store', present: true, lastUsedAt: c.d(25), usedBy: ['The Sketchfab Source, one asset at a time'] },
  ];
}

/** Which Connector stops working when a key is removed. */
export const KEY_CONNECTORS: Record<string, string | null> = {
  'key-anthropic': null,
  'key-higgsfield': 'higgsfield',
  'key-runway': 'runway',
  'key-sketchfab': 'sketchfab',
};

const call = (action: string, label: string, level: Level) => ({ action, label, level });

export function seedRoles(): RoleSetting[] {
  return [
    {
      role: 'coordinator',
      ceiling: 'Look',
      arrivesAtStage: 1,
      model: 'opus',
      does: 'Receives the request, writes the plan and hands each step to the Role that does it.',
      instructions:
        'Read the request and the Attached Scene before planning. Name the Attached Scene in every plan. Split the work into steps, one Role each, and say which steps are paid. Never act in the scene yourself; ask the Guard and report what it answers.',
      calls: [
        call('scene.summary', 'Summarise the scene', 'look'),
        call('selection.read', 'Read the selection', 'look'),
        call('files.list', 'List the Project files', 'look'),
        call('spend.summary', "Summarise this month's spend", 'look'),
      ],
      scope: null,
    },
    {
      role: 'material',
      ceiling: 'Change, materials only',
      arrivesAtStage: 1,
      model: 'sonnet',
      does: 'Builds and assigns materials, and finds the closest one in the Library.',
      instructions:
        'Look in the Library before building anything new. A material built from a photo is a paid step and is quoted first. Assigning a material to existing objects is a Change and waits for the artist. Never touch shape, position or layers.',
      calls: [
        call('material.details', "Read a material's details", 'look'),
        call('matforge.find-closest', 'MatForge: find the closest material', 'look'),
        call('material.create', 'Create a material', 'add'),
        call('matforge.build-from-photo', 'MatForge: build a material from a photo', 'add'),
        call('material.assign', 'Assign a material', 'change'),
        call('matforge.assign', 'MatForge: assign a material', 'change'),
      ],
      scope: 'Materials only',
    },
    {
      role: 'technical',
      ceiling: 'Look, later Change for path fixes',
      arrivesAtStage: 1,
      model: 'sonnet',
      does: 'Checks scene health, missing files and the Locked Set, and proposes what to lock.',
      instructions:
        'Report what is wrong before proposing a fix. Missing files and broken paths come first. Propose objects for the Locked Set with a reason; a person decides. A path fix is a Change and waits for the artist.',
      calls: [
        call('scene.dependencies', 'List the files the scene depends on', 'look'),
        call('objects.list', 'List the objects', 'look'),
        call('maxslim.report', 'MaxSlim: report what makes the scene heavy', 'look'),
        call('maxoptimizer.audit', 'MaxOptimizer: audit the scene', 'look'),
        call('paths.relink', 'Relink file paths', 'change'),
      ],
      scope: 'Path fixes only, at the Change level',
    },
    {
      role: 'creative-director',
      ceiling: 'Look',
      arrivesAtStage: 5,
      model: 'opus',
      does: 'Reviews renders against the references and the Standing Rules, and says what is worth a look.',
      instructions:
        'Compare each render with its references and the confirmed Standing Rules. Give advice only: never block a render and never change the scene. Say plainly when something passes.',
      calls: [
        call('cameras.list', 'List the cameras', 'look'),
        call('viewport.grab', 'Grab the viewport', 'look'),
        call('region.render', 'Render a region', 'look'),
      ],
      scope: 'Advice only',
    },
    {
      role: 'lighting',
      ceiling: 'Change, lights only',
      arrivesAtStage: 5,
      model: 'sonnet',
      does: 'Matches a camera to a reference light and adds or adjusts lights.',
      instructions:
        'Read the lights before changing any. New lights are Adds; changing an existing light is a Change and lists every light it alters. Keep to the Standing Rules on time of day and sky.',
      calls: [
        call('lights.list', 'List the lights', 'look'),
        call('maxgaffer.scenario-board', 'MaxGaffer: show lighting scenarios', 'look'),
        call('light.create', 'Create a light', 'add'),
        call('maxgaffer.seed-dome', 'MaxGaffer: add a dome light', 'add'),
        call('maxgaffer.match-camera', 'MaxGaffer: match a camera to a reference', 'change'),
      ],
      scope: 'Lights only',
    },
    {
      role: 'asset',
      ceiling: 'Add',
      arrivesAtStage: 7,
      model: 'sonnet',
      does: 'Places Library assets in the scene on a Sthyra layer.',
      instructions:
        'Place assets from the Library only, as proxies where one exists, on a layer that starts Sthyra_. A Generated Asset stays in the background until an artist promotes it. Never move or replace what is already in the scene.',
      calls: [
        call('objects.list', 'List the objects', 'look'),
        call('asset.merge', 'Merge an asset onto a Sthyra layer', 'add'),
        call('layer.create', 'Create a layer', 'add'),
      ],
      scope: 'New objects on Sthyra layers',
    },
    {
      role: 'rendering',
      ceiling: 'Look, plus job submission',
      arrivesAtStage: 8,
      model: 'sonnet',
      does: 'Checks the scene before a render, advises on settings and submits jobs to the Pool.',
      instructions:
        'Run the pre-render check before any submission. Never write over an earlier output. Advice on render settings is a Change and waits for the artist. Choose only workstations with enough free memory.',
      calls: [
        call('render-settings.read', 'Read the render settings', 'look'),
        call('cameras.list', 'List the cameras', 'look'),
        call('render-settings.change', 'Change the render settings', 'change'),
      ],
      scope: 'Render settings and job submission',
    },
    {
      role: 'visualisation',
      ceiling: 'No scene access',
      arrivesAtStage: 9,
      model: 'sonnet',
      does: 'Makes Finishes from real renders and Concepts, through a Connector, always quoted first.',
      instructions:
        'A Finish starts from a real render and keeps the architecture. A picture from a viewport grab is a Concept and is watermarked. Every picture is quoted before it is made. On an NDA Project nothing is made.',
      calls: [call('picture.generate', 'Make a picture', 'add')],
      scope: 'Pictures only, never the scene',
    },
    {
      role: 'landscape',
      ceiling: 'Add',
      arrivesAtStage: 10,
      model: 'sonnet',
      does: 'Plants and dresses the site with proxies on a Sthyra layer.',
      instructions:
        'Plant as proxies on a layer that starts Sthyra_. Keep paths, kerbs and the Locked Set clear. Say which Library assets you used.',
      calls: [
        call('objects.list', 'List the objects', 'look'),
        call('asset.merge', 'Merge an asset onto a Sthyra layer', 'add'),
      ],
      scope: 'Planting as proxies',
    },
    {
      role: 'modelling',
      ceiling: 'Add, later Change',
      arrivesAtStage: 10,
      model: 'sonnet',
      does: 'Adds simple repeating components and, later, moves or reshapes unlocked objects.',
      instructions:
        'Add simple repeating components on a Sthyra layer. Never reshape the building by instruction. A move or reshape of an existing object is a Change and is refused on the Locked Set.',
      calls: [
        call('object.details', "Read an object's details", 'look'),
        call('object.create', 'Create an object', 'add'),
        call('object.transform', 'Move, turn or scale an object', 'change'),
      ],
      scope: 'Simple repeating components',
    },
  ];
}
