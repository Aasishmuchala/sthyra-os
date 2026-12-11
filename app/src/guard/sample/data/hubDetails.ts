// Hub details (T12): what an Extension's sheet, a Connector's sheet and the SDK document show beyond the Hub's lists.
// Live facts (versions found, Roles, waiting Changes, keys, spend) are read from the Guard's state when asked;
// only what has no other home is seeded here.

import type { ExtensionDetail, ExtensionSetting, RoleId } from '../../types';

/** One thing an Extension needs: a Max Plugin by id, or 3ds Max itself, at a version. */
export interface NeedSpec {
  name: string;
  wants: string;
  /** A Max Plugin id, or 'max' for 3ds Max. */
  from: string;
  /** The lowest version that meets the need, compared number by number. */
  minVersion: string;
}

export interface ExtensionExtra {
  documentation: ExtensionDetail['documentation'];
  settings: ExtensionSetting[];
  needs: NeedSpec[];
  /** Roles that may call it when no Role's list names one of its commands. */
  roles: RoleId[];
  keyKeptIn: string;
  commandDetail: ExtensionDetail['commandDetail'];
}

const NO_KEY = 'Needs no key.';

const input = (name: string, kind: string, required = true) => ({ name, kind, required });

export const EXTENSION_EXTRAS: Record<string, ExtensionExtra> = {
  matforge: {
    documentation: [
      {
        heading: 'What it does',
        body: 'MatForge reads a reference photo and builds a V-Ray material from it on a Sthyra layer. It can also find the closest material already in the Library, which costs nothing.',
      },
      {
        heading: 'How it reaches the scene',
        body: 'Building a material is an Add: nothing that already exists is touched. Assigning it is a Change, so it waits for your approval and is written to a Change Record.',
      },
      {
        heading: 'What it sends out',
        body: 'The reference photo goes to Higgsfield, on Cloud Allowed Projects only. On an NDA Project the Guard refuses the paid step before anything leaves the studio.',
      },
    ],
    settings: [
      { id: 'map-size', label: 'Largest map', kind: 'choice', value: '4K', options: ['2K', '4K', '8K'], description: 'The size of the largest map MatForge writes.' },
      { id: 'library-first', label: 'Look in the Library first', kind: 'switch', value: true, description: 'Offer the closest Library material before building a new one.' },
      { id: 'name-prefix', label: 'Name prefix', kind: 'text', value: 'MF_', description: 'Put in front of the name of every material it builds.' },
    ],
    needs: [
      { name: 'V-Ray 7', wants: '7.0 or later', from: 'vray', minVersion: '7.0' },
      { name: '3ds Max 2026', wants: '2026 or later', from: 'max', minVersion: '2026' },
    ],
    roles: ['material'],
    keyKeptIn: 'The Higgsfield key, in the Windows credential store. Only the Guard reads it.',
    commandDetail: {
      'build-from-photo': {
        inputs: [input('Reference photo', 'picture'), input('Material name', 'text', false)],
        returns: 'A new V-Ray material on the Sthyra_Materials layer, and a preview.',
        longRunning: true,
      },
      'find-closest': {
        inputs: [input('Reference photo', 'picture')],
        returns: 'The closest Library material and how alike it is.',
        longRunning: false,
      },
      assign: {
        inputs: [input('Objects', 'objects'), input('Material', 'material')],
        returns: 'A Change Record: each object, its material before and after.',
        longRunning: false,
      },
    },
  },
  maxslim: {
    documentation: [
      {
        heading: 'What it does',
        body: 'MaxSlim reports what makes a scene heavy: duplicated geometry, oversized maps, modifier stacks nobody uses. Slimming does all three in one approved step.',
      },
      {
        heading: 'What slimming declares',
        body: 'Slimming declares the objects it will instance, the maps it will resize and the modifiers it will collapse. The Guard compares the scene before and after; anything changed outside that list undoes the step.',
      },
      {
        heading: 'Forest Pack',
        body: 'Scenes with Forest Pack scatters need Forest Pack 9.0 or later, so MaxSlim can leave the scatters alone. This workstation has an older version.',
      },
    ],
    settings: [
      { id: 'map-limit', label: 'Resize maps larger than', kind: 'choice', value: '4K', options: ['2K', '4K', '8K'], description: 'Maps above this size are resized when the scene is slimmed.' },
      { id: 'keep-modifiers', label: 'Keep modifiers on the Locked Set', kind: 'switch', value: true, description: 'Never collapse a modifier on an object in the Locked Set.' },
      { id: 'report-folder', label: 'Report folder', kind: 'text', value: '_sthyra_reports', description: 'Where the heaviness report is written, inside the scene folder.' },
    ],
    needs: [
      { name: '3ds Max 2026', wants: '2026 or later', from: 'max', minVersion: '2026' },
      { name: 'Forest Pack 9.0 or later', wants: '9.0 or later', from: 'forest-pack', minVersion: '9.0' },
    ],
    roles: ['technical'],
    keyKeptIn: NO_KEY,
    commandDetail: {
      report: {
        inputs: [input('Scene', 'the Attached Scene')],
        returns: 'The heaviest objects, maps and modifiers, with their memory.',
        longRunning: true,
      },
      'slim-scene': {
        inputs: [input('Scene', 'the Attached Scene'), input('Map limit', 'choice', false)],
        returns: 'What was instanced, resized and collapsed, and what the after-check found.',
        longRunning: true,
      },
    },
  },
  maxoptimizer: {
    documentation: [
      {
        heading: 'What it does',
        body: 'MaxOptimizer audits a scene for heavy geometry and repeated objects, and replaces repeated heavy objects with V-Ray proxies.',
      },
      {
        heading: 'How it reaches the scene',
        body: 'Making proxies is a Change. Objects in the Locked Set are refused by the Guard before MaxOptimizer is asked.',
      },
    ],
    settings: [
      { id: 'min-repeats', label: 'Make a proxy after', kind: 'choice', value: '5 copies', options: ['3 copies', '5 copies', '10 copies'], description: 'How many copies of one object before it becomes a proxy.' },
      { id: 'proxy-folder', label: 'Proxy folder', kind: 'text', value: '_proxies', description: 'Where proxy files are written, inside the scene folder.' },
    ],
    needs: [
      { name: 'V-Ray 7', wants: '7.0 or later', from: 'vray', minVersion: '7.0' },
      { name: 'tyFlow', wants: '1.100 or later', from: 'tyflow', minVersion: '1.100' },
    ],
    roles: ['technical'],
    keyKeptIn: NO_KEY,
    commandDetail: {
      audit: {
        inputs: [input('Scene', 'the Attached Scene')],
        returns: 'Heavy objects and groups of repeated objects, with their polygon counts.',
        longRunning: true,
      },
      'make-proxies': {
        inputs: [input('Objects', 'objects')],
        returns: 'A Change Record: each object and the proxy that replaced it.',
        longRunning: true,
      },
    },
  },
  maxrescue: {
    documentation: [
      {
        heading: 'What it does',
        body: 'MaxRescue finds where a heavy scene spends its memory and reduces it without changing what renders.',
      },
      {
        heading: 'Why it is off',
        body: 'Its last memory reduction stopped when 3ds Max stopped responding. It stays off until the workstation test passes.',
      },
    ],
    settings: [
      { id: 'target', label: 'Aim for', kind: 'choice', value: '48 GB', options: ['32 GB', '48 GB', '64 GB'], description: 'The memory the scene should fit in after reducing.' },
    ],
    needs: [{ name: '3ds Max 2026', wants: '2026 or later', from: 'max', minVersion: '2026' }],
    roles: ['technical'],
    keyKeptIn: NO_KEY,
    commandDetail: {
      'memory-report': {
        inputs: [input('Scene', 'the Attached Scene')],
        returns: 'Memory by object, map and modifier.',
        longRunning: true,
      },
      'reduce-memory': {
        inputs: [input('Scene', 'the Attached Scene'), input('Aim', 'choice', false)],
        returns: 'What was reduced, and what the after-check found.',
        longRunning: true,
      },
    },
  },
  maxgaffer: {
    documentation: [
      {
        heading: 'What it does',
        body: 'MaxGaffer shows lighting scenarios for a camera side by side, seeds a dome light from a reference sky, and changes the lights so a camera matches a reference.',
      },
      {
        heading: 'How it reaches the scene',
        body: 'A scenario board is a Look and a dome light is an Add. Matching a camera alters existing lights, so it is a Change and lists every light it alters before you approve.',
      },
    ],
    settings: [
      { id: 'options', label: 'Options to propose', kind: 'choice', value: '3', options: ['2', '3', '4'], description: 'How many lighting options a match proposes.' },
      { id: 'keep-sun', label: 'Keep the sun angle', kind: 'switch', value: false, description: 'Leave the sun where it is and match with the other lights only.' },
    ],
    needs: [{ name: 'V-Ray 7', wants: '7.0 or later', from: 'vray', minVersion: '7.0' }],
    roles: ['lighting'],
    keyKeptIn: NO_KEY,
    commandDetail: {
      'scenario-board': {
        inputs: [input('Camera', 'camera')],
        returns: 'Lighting scenarios as small region renders.',
        longRunning: true,
      },
      'seed-dome': {
        inputs: [input('Reference sky', 'picture')],
        returns: 'A new dome light on the Sthyra_Lights layer.',
        longRunning: false,
      },
      'match-camera': {
        inputs: [input('Camera', 'camera'), input('Reference', 'picture')],
        returns: 'A Change Record: each light, its values before and after.',
        longRunning: true,
      },
    },
  },
  maxdirector: {
    documentation: [
      {
        heading: 'What it does',
        body: 'MaxDirector proposes camera positions for a shot list and creates the ones you choose on a Sthyra layer.',
      },
      {
        heading: 'How it reaches the scene',
        body: 'Proposing is a Look. Creating a camera is an Add: it never moves an existing camera.',
      },
    ],
    settings: [
      { id: 'lens', label: 'Default lens', kind: 'choice', value: '28 mm', options: ['24 mm', '28 mm', '35 mm'], description: 'The focal length of proposed cameras.' },
      { id: 'eye-height', label: 'Eye height', kind: 'text', value: '1.6 m', description: 'The height of a proposed camera above the ground.' },
    ],
    needs: [{ name: '3ds Max 2026', wants: '2026 or later', from: 'max', minVersion: '2026' }],
    roles: ['visualisation'],
    keyKeptIn: NO_KEY,
    commandDetail: {
      'propose-shots': {
        inputs: [input('Shot list', 'text')],
        returns: 'Proposed camera positions, each with a viewport grab.',
        longRunning: true,
      },
      'create-camera': {
        inputs: [input('Proposal', 'proposal')],
        returns: 'A new camera on the Sthyra_Cameras layer.',
        longRunning: false,
      },
    },
  },
};

/** The MaxSlim run that the Guard undid after its check. Its time is read from the Change it made. */
export const UNDONE_RUN = {
  id: 'run-0884',
  extensionId: 'maxslim',
  changeId: 'chg-0122',
  commandName: 'slim-scene',
  projectName: 'Trifecta Veranza',
  durationSec: 412,
  message: 'MaxSlim changed more than it declared. The Guard undid the step.',
};

/** What each Connector needs beyond the Hub's list. */
export interface ConnectorExtra {
  writtenAnswer: { asked: string; state: 'drafted' | 'sent'; since: string | null } | null;
}

export const CONNECTOR_EXTRAS: Record<string, ConnectorExtra> = {
  poliigon: {
    writtenAnswer: {
      asked: 'Whether Sthyra OS may download Poliigon assets for the studio, by program, on the studio\'s own account.',
      state: 'drafted',
      since: null,
    },
  },
  cosmos: {
    writtenAnswer: {
      asked: 'Whether Sthyra OS may place Chaos Cosmos assets in a scene by program, and how render licences are counted.',
      state: 'drafted',
      since: null,
    },
  },
};

export const SDK_SECTIONS: { heading: string; body: string }[] = [
  {
    heading: 'What an Extension is',
    body: 'An Extension is a package built on the Sthyra SDK. It adds a capability to Sthyra OS: a name, a version, a summary, what it needs, what it sends out, and a list of commands.',
  },
  {
    heading: 'Commands and levels',
    body: 'Every command declares one level. A Look only reads the scene. An Add creates new objects, materials or lights and touches nothing that existed. A Change alters or deletes something that existed, and declares what it alters. The Guard classifies a command by what it declares, never by its name.',
  },
  {
    heading: 'Paid commands',
    body: 'A command that costs money declares the Connector it uses. The Guard quotes it before it runs, refuses it on an NDA Project when the Connector sends pictures, and refuses it at the Project\'s monthly cap.',
  },
  {
    heading: 'The common result',
    body: 'Every command returns the same shape: what it did, in rows a person can read; the objects it created; and, for a Change, the Change Record with each value before and after. A command that fails says why in one plain sentence.',
  },
  {
    heading: 'Reaching the scene only through the Guard',
    body: 'An Extension never talks to 3ds Max directly. Each command is sent to the Guard, which checks the Locked Set, the Project setting, the cap and whether 3ds Max is free, asks for approval where the level needs it, and compares the scene before and after. Anything changed outside what was declared is undone.',
  },
  {
    heading: 'Switching an Extension off',
    body: 'An Extension that is off cannot be called by any Role. A Change of it that is still waiting for approval is refused when someone approves it.',
  },
];
