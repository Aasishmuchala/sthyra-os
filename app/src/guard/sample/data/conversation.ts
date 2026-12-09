// Seeded chat, plans and Quotes. Veranza's four messages are the worked example.

import type { ChatMessage, Plan, Quote } from '../../types';
import { media, type Clock } from './clock';
import { MEERA, DEV, ANIKA } from './seats';

export function seedMessages(c: Clock): ChatMessage[] {
  return [
    // Trifecta Veranza: the worked example
    {
      id: 'msg-0201',
      projectId: 'veranza',
      at: c.min(40),
      author: { kind: 'person', person: MEERA },
      blocks: [
        {
          type: 'attachment',
          fileName: 'ref-travertine.jpg',
          media: media('ref-travertine.jpg', 'A honed travertine wall, close'),
          withheldFromAi: false,
        },
        { type: 'text', text: 'make the selected wall travertine, like this photo' },
      ],
    },
    {
      id: 'msg-0202',
      projectId: 'veranza',
      at: c.min(39),
      author: { kind: 'role', role: 'coordinator' },
      blocks: [
        {
          type: 'text',
          text: 'Here is the plan for Veranza_Tower_A_v14.max. Step 2 is paid, so its cost is quoted before it runs.',
        },
        { type: 'plan', planId: 'plan-0052' },
      ],
    },
    {
      id: 'msg-0203',
      projectId: 'veranza',
      at: c.min(38),
      author: { kind: 'role', role: 'material' },
      blocks: [{ type: 'quote', quoteId: 'q-0031' }],
    },
    {
      id: 'msg-0204',
      projectId: 'veranza',
      at: c.min(12),
      author: { kind: 'role', role: 'material' },
      blocks: [
        {
          type: 'text',
          text: 'Travertine_Veranza_01 is built. Assigning it alters three existing objects, so it waits for your decision.',
        },
        { type: 'change', changeId: 'chg-0147' },
      ],
    },

    // Alder Court
    {
      id: 'msg-0101',
      projectId: 'alder',
      at: c.h(2.4),
      author: { kind: 'person', person: DEV },
      blocks: [{ type: 'text', text: 'swap the courtyard soffit to the natural oak slats from the material board' }],
    },
    {
      id: 'msg-0102',
      projectId: 'alder',
      at: c.h(2.2),
      author: { kind: 'role', role: 'material' },
      blocks: [
        {
          type: 'text',
          text: 'Oak_Slat_Natural is already in the scene. Assigning it to the two soffit panels alters existing objects, so it waited for a decision.',
        },
      ],
    },
    {
      id: 'msg-0103',
      projectId: 'alder',
      at: c.h(2.1),
      author: { kind: 'guard' },
      blocks: [
        {
          type: 'text',
          text: 'Applied in Alder_Court_Block_B_v07.max as one undo step. Change Record cr-0061 is written. Keep or Reverse?',
        },
        { type: 'change', changeId: 'chg-0061' },
      ],
    },

    // Birchfield House: text only, as an NDA Project
    {
      id: 'msg-0301',
      projectId: 'birchfield',
      at: c.d(1),
      author: { kind: 'person', person: ANIKA },
      blocks: [{ type: 'text', text: 'which cameras still use the old terrace deck material?' }],
    },
    {
      id: 'msg-0302',
      projectId: 'birchfield',
      at: c.d(1),
      author: { kind: 'role', role: 'coordinator' },
      blocks: [
        {
          type: 'text',
          text: 'Cameras C02 and C03 see Terrace_Deck, which uses Teak_Oiled. This is an NDA Project, so I read the scene as text only.',
        },
        {
          type: 'look-result',
          title: 'Cameras that see Terrace_Deck',
          rows: [
            { label: 'C02', value: 'Teak_Oiled, 38% of the frame' },
            { label: 'C03', value: 'Teak_Oiled, 12% of the frame' },
          ],
        },
      ],
    },
  ];
}

export function seedPlans(): Plan[] {
  return [
    {
      id: 'plan-0052',
      projectId: 'veranza',
      sceneFileName: 'Veranza_Tower_A_v14.max',
      summary: 'Make the selected west facade travertine, matched to the reference photo.',
      steps: [
        {
          n: 1,
          text: 'Read the selection and its current materials',
          role: 'coordinator',
          level: 'look',
          requestKind: 'typed-action',
          paid: false,
          status: 'done',
        },
        {
          n: 2,
          text: 'Build a travertine material from the photo with MatForge',
          role: 'material',
          level: 'add',
          requestKind: 'extension-command',
          paid: true,
          status: 'done',
          quoteId: 'q-0031',
        },
        {
          n: 3,
          text: 'Assign the new material to the 3 selected objects',
          role: 'material',
          level: 'change',
          requestKind: 'typed-action',
          paid: false,
          status: 'waiting',
          changeId: 'chg-0147',
        },
      ],
    },
  ];
}

export function seedQuotes(c: Clock): Quote[] {
  return [
    {
      id: 'q-0031',
      projectId: 'veranza',
      label: 'MatForge: build a material from the photo',
      connectorId: 'higgsfield',
      connectorName: 'Higgsfield',
      role: 'material',
      amountCents: 35,
      spendAfterCents: 3840,
      capCents: 10000,
      warning: false,
      state: 'ran',
      createdAt: c.min(38),
      decidedAt: c.min(36),
      decidedBy: MEERA,
    },
  ];
}
