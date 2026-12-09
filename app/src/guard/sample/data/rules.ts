// Seeded Standing Rules.

import type { StandingRule } from '../../types';
import type { Clock } from './clock';

export function seedRules(c: Clock): StandingRule[] {
  const confirmed = (projectId: string, id: string, text: string, by: string, at: string): StandingRule => ({
    id,
    projectId,
    text,
    state: 'confirmed',
    proposedBy: null,
    basis: null,
    confirmedBy: by,
    at,
  });
  return [
    confirmed('veranza', 'rule-0101', 'Keep the podium in board-formed concrete.', 'Meera', c.d(6)),
    confirmed('veranza', 'rule-0102', 'Every exterior camera is rendered at 5K, 16:9.', 'Meera', c.d(6)),
    confirmed('veranza', 'rule-0103', 'The west facade is the hero facade. Check every material on it against the client sample board.', 'Dev', c.d(5)),
    confirmed('veranza', 'rule-0104', 'Water in the foreground stays calm, never rippled.', 'Meera', c.d(4)),
    confirmed('veranza', 'rule-0105', 'No people on balconies above level 10.', 'Dev', c.d(2)),
    {
      id: 'rule-0106',
      projectId: 'veranza',
      text: 'Use Bronze_Anodised_Dark for every canopy and fascia.',
      state: 'proposed',
      proposedBy: 'material',
      basis: 'Canopy fascia in Bronze_Anodised_Dark was kept on 4 objects; a lighter bronze was later kept on one.',
      confirmedBy: null,
      at: c.h(19),
    },
    {
      id: 'rule-0107',
      projectId: 'veranza',
      text: 'Keep the sun at 0.9 intensity for day cameras.',
      state: 'proposed',
      proposedBy: 'lighting',
      basis: 'The sun was lowered from 1.2 to 0.9 yesterday and kept.',
      confirmedBy: null,
      at: c.h(22),
    },
    confirmed('alder', 'rule-0201', 'Pool water stays turquoise in every camera.', 'Dev', c.d(4)),
    confirmed('alder', 'rule-0202', 'Soffits and pergola stay in natural timber.', 'Dev', c.d(3)),
    {
      id: 'rule-0203',
      projectId: 'alder',
      text: 'Dusk cameras use the warm interior lighting preset.',
      state: 'proposed',
      proposedBy: 'lighting',
      basis: 'The dusk Finish of camera C01 was kept with warm interiors.',
      confirmedBy: null,
      at: c.d(1),
    },
    confirmed('birchfield', 'rule-0301', 'Nothing about this Project is sent outside the studio.', 'Anika', c.d(9)),
    confirmed('birchfield', 'rule-0302', 'The lawn is always freshly mown, with no fallen leaves.', 'Anika', c.d(7)),
    confirmed('cedar', 'rule-0401', 'Massing only until the client signs off the brief.', 'Meera', c.d(3)),
  ];
}
