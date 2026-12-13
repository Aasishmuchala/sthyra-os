// Free Scripts (rule FS). A Free Script cannot say what it will do before it runs, so what it does to the sample
// scene comes from a table keyed by the exact script text; any other text touches nothing that is locked.
// After it runs the Guard compares the Locked Set with how it was before.

import type { AfterCheck, Change, ChatBlock } from '../../types';
import { fingerprintDifference, fingerprintOf } from '../rules';
import type { Core } from '../kernel';
import { writeAll, writeProp } from './apply';

interface ScriptEffect {
  /** What the script writes, by object id. */
  writes: { objectId: string; property: string; after: string }[];
  /** Whether 3ds Max's undo puts every write back. */
  undoRestores: boolean;
}

export const SCRIPT_RENAME = [
  '-- Rename the west facade objects by level',
  'for obj in (getNodeByName "Facade_Cladding_West_T1" all:true) + (getNodeByName "Facade_Cladding_West_T2" all:true) do (',
  '  local level = formattedPrint (floor (obj.pos.z / 3150) + 1) format:"02d"',
  '  obj.name = "Facade_West_L" + level + "_" + obj.name',
  ')',
].join('\n');

export const SCRIPT_PIVOT = [
  "-- Reset the podium wall's pivot to the base of its east face",
  'local wall = getNodeByName "Podium_Wall_East"',
  'wall.pivot = [wall.max.x, wall.center.y, wall.min.z]',
  'resetXForm wall',
].join('\n');

export const SCRIPT_COLLAPSE = [
  '-- Collapse the canopy modifier stacks',
  'for obj in geometry where matchPattern obj.name pattern:"Canopy_*" do (',
  '  collapseStack obj',
  ')',
  '-- The canopy shares an instanced modifier with the tower mullions',
  'collapseStack (getNodeByName "Mullion_Grid_Tower_A")',
].join('\n');

const EFFECTS: Record<string, ScriptEffect> = {
  [SCRIPT_RENAME]: {
    writes: [
      { objectId: 'obj-vz-2041', property: 'Name', after: 'Facade_West_L01_Facade_Cladding_West_T1' },
      { objectId: 'obj-vz-2042', property: 'Name', after: 'Facade_West_L02_Facade_Cladding_West_T2' },
    ],
    undoRestores: true,
  },
  [SCRIPT_PIVOT]: {
    writes: [{ objectId: 'obj-vz-0007', property: 'Pivot', after: '41450, 8650, 0' }],
    undoRestores: true,
  },
  [SCRIPT_COLLAPSE]: {
    writes: [
      { objectId: 'obj-vz-3101', property: 'Modifiers', after: 'Collapsed' },
      { objectId: 'obj-vz-3102', property: 'Modifiers', after: 'Collapsed' },
      { objectId: 'obj-vz-0071', property: 'Vertices', after: '96,480' },
    ],
    undoRestores: false,
  },
};

/** Runs an approved Free Script on the sample scene and compares the Locked Set before and after. */
export function runFreeScript(core: Core, change: Change): void {
  const { state, store } = core;
  const projectId = change.projectId;
  const effect = EFFECTS[change.script?.code ?? ''];
  const objects = core.objects(projectId);
  const lockedBefore = new Map(objects.filter((o) => o.locked).map((o) => [o.id, fingerprintOf(o)]));

  const writes = (effect?.writes ?? [])
    .map((w) => ({ ...w, object: objects.find((o) => o.id === w.objectId) }))
    .filter((w) => w.object)
    .map((w) => ({ objectId: w.objectId, property: w.property, before: w.object!.props[w.property] ?? '', after: w.after }));
  // One step: if any write fails, the ones made are put back and the error stands (the approval puts the Change back).
  writeAll(
    core,
    writes.map((w) => ({ objectId: w.objectId, property: w.property, value: w.after })),
  );
  state.scriptEffects[change.id] = writes;

  const differing = objects
    .filter((o) => lockedBefore.has(o.id))
    .flatMap((o) => {
      const what = fingerprintDifference({ props: o.props, fingerprint: lockedBefore.get(o.id)! });
      return what ? [{ objectId: o.id, objectName: o.name, what }] : [];
    });
  const count = objects.length;
  const afterCheck: AfterCheck = {
    ranAt: core.now(),
    objectsBefore: count,
    objectsAfter: count,
    materialAssignmentsChanged: writes.filter((w) => w.property === 'Material').length,
    lockedSet: differing.length ? 'differs' : 'unchanged',
    differing,
    declared: 'not-declared',
    outsideDeclared: [],
    action: 'none',
  };
  const names = differing.map((d) => d.objectName).join(', ');
  const meta = state.lockedSets[projectId];
  const person = core.person();

  if (differing.length === 0) {
    change.state = 'awaiting-verdict';
    core.say(projectId, { kind: 'guard' }, [
      {
        type: 'text',
        text: `Applied in ${change.sceneFileName} as one undo step. The Locked Set is unchanged. A Free Script has no Change Record; the Recovery Point taken before it stands in.`,
      },
    ]);
  } else if (effect?.undoRestores) {
    for (const w of [...writes].reverse()) writeProp(core, w.objectId, w.property, w.before);
    afterCheck.action = 'undone';
    change.state = 'reversed';
    change.reversedVia = 'after-check';
    change.verdictAt = core.now();
    const text = `${change.id} changed the Locked Set (${names}). The step was undone. Nothing is different in ${change.sceneFileName}.`;
    store.appendHistory({
      projectId,
      kind: 'refusal',
      summary: text,
      person: person.name,
      role: change.role,
      level: 'change',
      changeId: change.id,
    });
    core.say(projectId, { kind: 'guard' }, [{ type: 'notice', tone: 'warning', text }]);
  } else {
    afterCheck.action = 'recovery-point-offered';
    change.state = 'awaiting-verdict';
    core.say(projectId, { kind: 'guard' }, [
      {
        type: 'notice',
        tone: 'warning',
        text: `${change.id} changed the Locked Set (${names}) and undo did not put it back. Restore the Recovery Point taken before this Free Script.`,
      },
    ]);
  }
  if (meta) {
    meta.lastCheckedAt = core.now();
    meta.lastCheckResult = differing.length && afterCheck.action !== 'undone' ? 'differs' : 'unchanged';
  }
  change.afterCheck = afterCheck;
  change.applyProgress = null;
  core.mark(change.id);
}

/** The reason Keep is refused while a Free Script's after-check offers the Recovery Point. */
export const KEEP_DIFFERS_REASON = 'The Locked Set differs. Restore the Recovery Point taken before this Free Script.';

/** The three seeded Free Scripts, as sample requests for Veranza. */
export function registerFreeScripts(core: Core): void {
  const request = (id: string, label: string, script: string, purpose: string) => ({
    id,
    projectId: 'veranza',
    label,
    role: 'technical' as const,
    run: async (): Promise<ChatBlock[]> => {
      const outcome = core.submit({
        projectId: 'veranza',
        role: 'technical',
        requestKind: 'free-script',
        action: 'free-script.propose',
        values: { script, purpose, title: label },
      });
      if (outcome.status === 'refused') return [{ type: 'refusal', refusal: outcome.refusal }];
      if (outcome.status !== 'awaiting-decision') return [{ type: 'text', text: 'The Guard answered without a Change.' }];
      return [
        {
          type: 'text',
          text: 'No Typed Action or Extension Command does this, so it is a Free Script. Read it before you decide: a Recovery Point is taken first and the Locked Set is compared before and after.',
        },
        { type: 'change', changeId: outcome.changeId },
      ];
    },
  });
  core.registerRequests('Free Script', [
    request('veranza-fs-rename', 'Rename the facade objects by level', SCRIPT_RENAME, 'Put the level number in the name of each west facade object.'),
    request('veranza-fs-pivot', "Reset the podium wall's pivot", SCRIPT_PIVOT, "Move the podium wall's pivot to the base of its east face."),
    request('veranza-fs-collapse', 'Collapse the canopy modifier stacks', SCRIPT_COLLAPSE, 'Collapse the canopy modifier stacks to lighten the scene.'),
  ]);
}
