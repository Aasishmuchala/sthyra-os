// Workflows (T12): the four seeded Workflows, two past runs, and what each action is sent with when a run reaches it.
// A Workflow holds only Typed Actions and Extension Commands. Every step still passes the Guard when it runs.

import type { Workflow, WorkflowRun, WorkflowStep } from '../../types';
import type { Clock } from './clock';
import { DEV, MEERA } from './seats';

/** What a step is sent with when a run reaches it. Anything not listed is sent on the Project's selection. */
export interface StepRequest {
  /** Which objects the step names: none, the Project's selection, or the scene's main lights. */
  target: 'none' | 'selection' | 'lights';
  values?: Record<string, string>;
  paid?: { connectorId: string; amountCents: number; label: string };
  sendsPicture?: { connectorId: string };
}

export const STEP_REQUESTS: Record<string, StepRequest> = {
  'selection.read': { target: 'none' },
  'scene.summary': { target: 'none' },
  'scene.dependencies': { target: 'none' },
  'object.details': { target: 'selection' },
  'matforge.build-from-photo': { target: 'none' },
  'matforge.find-closest': { target: 'none' },
  'matforge.assign': { target: 'selection', values: { material: 'Travertine_Honed_MatForge' } },
  'material.assign': { target: 'selection', values: { material: 'Travertine_Honed_MatForge' } },
  'maxslim.report': { target: 'none' },
  'maxslim.slim-scene': { target: 'none', values: { title: 'Slim the scene with MaxSlim' } },
  'maxgaffer.match-camera': {
    target: 'lights',
    values: { property: 'Light settings', before: 'As lit now', value: 'Matched to the dusk reference', title: 'Match the main lights to the dusk reference' },
  },
  'picture.generate': {
    target: 'none',
    paid: { connectorId: 'higgsfield', amountCents: 60, label: 'A Finish of the dusk view' },
    sendsPicture: { connectorId: 'higgsfield' },
  },
  'object.set-aside': { target: 'selection', values: { title: 'Set the selected objects aside' } },
};

/** The scene's main lights, by name: the sun and the facade washes. */
export const MAIN_LIGHTS = /^(Sun_|Light_Facade_Wash_)/;

const step = (
  n: number,
  text: string,
  requestKind: WorkflowStep['requestKind'],
  action: string,
  role: WorkflowStep['role'],
  level: WorkflowStep['level'],
  paid = false,
): WorkflowStep => ({ n, text, requestKind, action, role, level, paid, approvalPoint: level === 'change' });

/** The steps of "Reference to material", also what the sample drafts from any sentence. */
export function referenceToMaterialSteps(): WorkflowStep[] {
  return [
    step(1, 'Read the selection and its current materials', 'typed-action', 'selection.read', 'coordinator', 'look'),
    step(2, 'Build a material from the reference photo with MatForge', 'extension-command', 'matforge.build-from-photo', 'material', 'add', true),
    step(3, 'Assign the new material to the selection', 'extension-command', 'matforge.assign', 'material', 'change'),
    step(4, "Read the objects' details to confirm the material", 'typed-action', 'object.details', 'coordinator', 'look'),
  ];
}

export const REFERENCE_SUMMARY =
  'Builds a material from a reference photo and assigns it to the selection. Stops for the Quote and for your approval.';

export function seedWorkflows(c: Clock): Workflow[] {
  return [
    {
      id: 'wf-reference-to-material',
      name: 'Reference to material',
      summary: REFERENCE_SUMMARY,
      writtenFrom: 'Take the reference photo, build a matching material and put it on what I have selected.',
      createdBy: MEERA.name,
      createdAt: c.d(21),
      steps: referenceToMaterialSteps(),
      runs: [],
    },
    {
      id: 'wf-pre-render-slim',
      name: 'Pre-render and slim',
      summary: 'Reports what makes the scene heavy, then slims it in one approved step.',
      writtenFrom: 'Before a render, show me what is heavy and slim the scene.',
      createdBy: DEV.name,
      createdAt: c.d(18),
      steps: [
        step(1, 'Report what makes the scene heavy with MaxSlim', 'extension-command', 'maxslim.report', 'technical', 'look'),
        step(2, 'Slim the scene with MaxSlim', 'extension-command', 'maxslim.slim-scene', 'technical', 'change'),
      ],
      runs: [],
    },
    {
      id: 'wf-dusk-set',
      name: 'Dusk set',
      summary: 'Matches the main lights to the dusk reference, then makes a Finish of the dusk view.',
      writtenFrom: 'Light the scene like the dusk reference and make a Finish of it.',
      createdBy: MEERA.name,
      createdAt: c.d(9),
      steps: [
        step(1, 'Match the main lights to the dusk reference with MaxGaffer', 'extension-command', 'maxgaffer.match-camera', 'lighting', 'change'),
        step(2, 'Make a Finish of the dusk view', 'typed-action', 'picture.generate', 'visualisation', 'add', true),
      ],
      runs: [],
    },
    {
      id: 'wf-tidy-scene',
      name: 'Tidy scene',
      summary: 'Summarises the scene, lists the files it depends on, and sets the selected objects aside.',
      writtenFrom: 'Tidy the scene: tell me what is in it, what files it needs, and set aside what I selected.',
      createdBy: DEV.name,
      createdAt: c.d(30),
      steps: [
        step(1, 'Summarise the scene', 'typed-action', 'scene.summary', 'coordinator', 'look'),
        step(2, 'List the files the scene depends on', 'typed-action', 'scene.dependencies', 'technical', 'look'),
        step(3, 'Set the selected objects aside', 'typed-action', 'object.set-aside', 'technical', 'change'),
      ],
      runs: [],
    },
  ];
}

/** Two past runs: one finished, one the Guard undid after its check. */
export function seedRuns(c: Clock): WorkflowRun[] {
  return [
    {
      id: 'wfrun-0002',
      workflowId: 'wf-tidy-scene',
      workflowName: 'Tidy scene',
      projectId: 'alder',
      projectName: 'Alder Court',
      startedAt: c.d(3),
      state: 'done',
      atStep: 3,
      steps: [
        { n: 1, status: 'done' },
        { n: 2, status: 'done' },
        { n: 3, status: 'done', note: 'Applied after your approval.' },
      ],
    },
    {
      id: 'wfrun-0001',
      workflowId: 'wf-pre-render-slim',
      workflowName: 'Pre-render and slim',
      projectId: 'veranza',
      projectName: 'Trifecta Veranza',
      startedAt: c.d(6),
      state: 'stopped',
      atStep: 2,
      steps: [
        { n: 1, status: 'done' },
        {
          n: 2,
          status: 'reversed',
          changeId: 'chg-0122',
          note: 'MaxSlim changed more than it declared, so the Guard undid the step.',
        },
      ],
    },
  ];
}
