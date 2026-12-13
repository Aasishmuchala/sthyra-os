// Seeded History, oldest first. Each seeded Change has the entries its state implies.

import type { HistoryEntry } from '../../types';
import type { NewHistoryEntry } from '../store';
import { lockedSetReason } from '../rules';
import type { Clock } from './clock';

type Seed = Omit<NewHistoryEntry, 'at'> & { at: string };

function veranza(c: Clock): Seed[] {
  const p = 'veranza';
  return [
    { projectId: p, at: c.d(6), kind: 'locked-set', summary: 'Named the Locked Set: 312 objects that make up the building.', person: 'Meera' },
    { projectId: p, at: c.d(6), kind: 'rule', summary: 'Confirmed a Standing Rule: Keep the podium in board-formed concrete.', person: 'Meera' },
    { projectId: p, at: c.d(6), kind: 'approval', summary: 'Approved chg-0122: Slim the scene with MaxSlim.', person: 'Dev', role: 'technical', level: 'change', changeId: 'chg-0122' },
    { projectId: p, at: c.d(6), kind: 'refusal', summary: 'chg-0122 changed more than MaxSlim declared (Canopy_Fascia_02, Balcony_Railing_L07). The step was undone. Nothing is different in Veranza_Tower_A_v14.max.', person: 'Dev', role: 'technical', level: 'change', changeId: 'chg-0122' },
    { projectId: p, at: c.d(5), kind: 'recovery-point', summary: 'Took Recovery Point Veranza_Tower_A_v14_recovery_07.max before the Free Script chg-0128.', person: 'Meera', role: 'technical', level: 'change', changeId: 'chg-0128' },
    { projectId: p, at: c.d(5), kind: 'approval', summary: 'Approved chg-0128, a Free Script: Rename 212 objects by layer. Recovery Point taken first.', person: 'Meera', role: 'technical', level: 'change', changeId: 'chg-0128' },
    { projectId: p, at: c.d(5), kind: 'kept', summary: 'Kept chg-0128: Rename 212 objects by layer.', person: 'Meera', role: 'technical', level: 'change', changeId: 'chg-0128' },
    { projectId: p, at: c.d(4.5), kind: 'approval', summary: 'Approved chg-0130: Set Site_Hoarding_North and Site_Hoarding_East aside.', person: 'Meera', role: 'technical', level: 'change', changeId: 'chg-0130' },
    { projectId: p, at: c.d(4.5), kind: 'change-record', summary: 'Change Record cr-0130 written: 2 objects set aside from SITE_Temporary.', person: 'Meera', role: 'technical', level: 'change', changeId: 'chg-0130' },
    { projectId: p, at: c.d(4.5), kind: 'kept', summary: 'Kept chg-0130: the site hoarding is set aside.', person: 'Meera', role: 'technical', level: 'change', changeId: 'chg-0130' },
    { projectId: p, at: c.d(4), kind: 'rejection', summary: 'Rejected chg-0132: Assign Brick_Clinker_Grey to Podium_Wall_East.', person: 'Meera', role: 'material', level: 'change', changeId: 'chg-0132' },
    { projectId: p, at: c.d(3), kind: 'approval', summary: 'Approved chg-0135: Move Site_Crane_Temp 2 m north.', person: 'Meera', role: 'modelling', level: 'change', changeId: 'chg-0135' },
    { projectId: p, at: c.d(3), kind: 'change-record', summary: 'Change Record cr-0135 written: Site_Crane_Temp position.', person: 'Meera', role: 'modelling', level: 'change', changeId: 'chg-0135' },
    { projectId: p, at: c.d(3), kind: 'reversed', summary: 'Reversed chg-0135: Site_Crane_Temp is back where it was.', person: 'Meera', role: 'modelling', level: 'change', changeId: 'chg-0135' },
    { projectId: p, at: c.d(2), kind: 'approval', summary: 'Approved chg-0139: Assign Bronze_Anodised_Dark to Canopy_Fascia_01 to 04.', person: 'Dev', role: 'material', level: 'change', changeId: 'chg-0139' },
    { projectId: p, at: c.d(2), kind: 'change-record', summary: 'Change Record cr-0139 written: Canopy fascia material on 4 objects.', person: 'Dev', role: 'material', level: 'change', changeId: 'chg-0139' },
    { projectId: p, at: c.d(2), kind: 'kept', summary: 'Kept chg-0139: Canopy fascia in Bronze_Anodised_Dark.', person: 'Dev', role: 'material', level: 'change', changeId: 'chg-0139' },
    { projectId: p, at: c.h(23), kind: 'approval', summary: 'Approved chg-0141: Lower Sun_Main intensity from 1.2 to 0.9.', person: 'Meera', role: 'lighting', level: 'change', changeId: 'chg-0141' },
    { projectId: p, at: c.h(23), kind: 'change-record', summary: 'Change Record cr-0141 written: Sun_Main intensity.', person: 'Meera', role: 'lighting', level: 'change', changeId: 'chg-0141' },
    { projectId: p, at: c.h(22.9), kind: 'kept', summary: 'Kept chg-0141: Sun_Main at 0.9.', person: 'Meera', role: 'lighting', level: 'change', changeId: 'chg-0141' },
    { projectId: p, at: c.h(20.1), kind: 'standing-approval', summary: 'Standing Approval for Material assigned on Canopy fascia (4 objects), until that session ended.', person: 'Dev', role: 'material', level: 'change' },
    { projectId: p, at: c.h(20), kind: 'approval', summary: 'Approved chg-0144: Assign Bronze_Anodised_Light to Canopy_Fascia_03.', person: 'Dev', role: 'material', level: 'change', changeId: 'chg-0144' },
    { projectId: p, at: c.h(20), kind: 'change-record', summary: 'Change Record cr-0144 written: Canopy_Fascia_03 material.', person: 'Dev', role: 'material', level: 'change', changeId: 'chg-0144' },
    { projectId: p, at: c.h(19.8), kind: 'kept', summary: 'Kept chg-0144: Canopy_Fascia_03 in Bronze_Anodised_Light.', person: 'Dev', role: 'material', level: 'change', changeId: 'chg-0144' },
    { projectId: p, at: c.h(3), kind: 'refusal', summary: lockedSetReason(['Podium_Wall_East']), person: 'Meera', role: 'modelling', level: 'change' },
    { projectId: p, at: c.min(38), kind: 'quote', summary: 'Quote q-0031: MatForge: build a material from the photo, $0.35 through Higgsfield.', person: 'Meera', role: 'material', level: 'add' },
    { projectId: p, at: c.min(36), kind: 'spend', summary: 'Accepted q-0031: MatForge built Travertine_Veranza_01 from the photo.', person: 'Meera', role: 'material', level: 'add', costCents: 35 },
    { projectId: p, at: c.min(12), kind: 'request', summary: 'Material asked to assign Travertine_Veranza_01 to 3 objects on the west facade.', person: 'Meera', role: 'material', level: 'change', changeId: 'chg-0147' },
  ];
}

function alder(c: Clock): Seed[] {
  const p = 'alder';
  return [
    { projectId: p, at: c.d(4), kind: 'rule', summary: 'Confirmed a Standing Rule: Pool water stays turquoise in every camera.', person: 'Dev' },
    { projectId: p, at: c.d(1), kind: 'quote', summary: 'Quote q-0029: Dusk Finish of camera C01, $0.60 through Higgsfield.', person: 'Dev', role: 'visualisation', level: 'add' },
    { projectId: p, at: c.d(1), kind: 'spend', summary: 'Accepted q-0029: Dusk Finish of camera C01.', person: 'Dev', role: 'visualisation', level: 'add', costCents: 60 },
    { projectId: p, at: c.h(2.2), kind: 'request', summary: 'Material asked to assign Oak_Slat_Natural to 2 objects in the courtyard soffit.', person: 'Dev', role: 'material', level: 'change', changeId: 'chg-0061' },
    { projectId: p, at: c.h(2.1), kind: 'approval', summary: 'Approved chg-0061: Assign Oak_Slat_Natural to 2 objects.', person: 'Dev', role: 'material', level: 'change', changeId: 'chg-0061' },
    { projectId: p, at: c.h(2.1), kind: 'change-record', summary: 'Change Record cr-0061 written: Courtyard soffit material on 2 objects.', person: 'Dev', role: 'material', level: 'change', changeId: 'chg-0061' },
  ];
}

function birchfield(c: Clock): Seed[] {
  const p = 'birchfield';
  return [
    { projectId: p, at: c.d(9), kind: 'locked-set', summary: 'Named the Locked Set: 96 objects that make up the clubhouse.', person: 'Anika' },
    { projectId: p, at: c.d(9), kind: 'rule', summary: 'Confirmed a Standing Rule: Nothing about this Project is sent outside the studio.', person: 'Anika' },
    { projectId: p, at: c.d(2), kind: 'refusal', summary: 'Birchfield House is an NDA Project. No picture, drawing or file leaves the studio, so Higgsfield cannot be used.', person: 'Anika', role: 'visualisation', level: 'add' },
    { projectId: p, at: c.d(1), kind: 'request', summary: 'Coordinator read which cameras see Terrace_Deck.', person: 'Anika', role: 'coordinator', level: 'look' },
    { projectId: p, at: c.d(1), kind: 'request', summary: 'Marked camera C02 as sent to the client.', person: 'Anika' },
  ];
}

function cedar(c: Clock): Seed[] {
  return [
    { projectId: 'cedar', at: c.d(3), kind: 'rule', summary: 'Confirmed a Standing Rule: Massing only until the client signs off the brief.', person: 'Meera' },
  ];
}

export function seedHistory(c: Clock): HistoryEntry[] {
  const all = [...veranza(c), ...alder(c), ...birchfield(c), ...cedar(c)];
  const seqByProject: Record<string, number> = {};
  return all.map((e, i) => {
    const seq = (seqByProject[e.projectId] ?? 0) + 1;
    seqByProject[e.projectId] = seq;
    return {
      id: `h-${String(i + 1).padStart(4, '0')}`,
      seq,
      projectId: e.projectId,
      at: e.at,
      kind: e.kind,
      summary: e.summary,
      person: e.person ?? null,
      role: e.role ?? null,
      level: e.level ?? null,
      changeId: e.changeId ?? null,
      costCents: e.costCents ?? 0,
    };
  });
}

/** History ids continue after the seeded ones. */
export const FIRST_NEW_HISTORY_ID = 1000;
