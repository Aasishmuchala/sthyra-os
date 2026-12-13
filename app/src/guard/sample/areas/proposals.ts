// Proposals (T4), member `proposals`: options a Role offers, chosen or dismissed by a person. A proposal never
// runs by itself. Choosing sends the option through `k.submit`, so the Locked Set, NDA, cap, Extension and
// Max rules apply unchanged: a lighting option is a Change that waits for approval; the others are Adds.

import type { ProposalsMethods } from '../../client';
import type { ActionRequest, ChatBlock, Plan, Proposal, ProposalKind, ProposalOption, RequestOutcome } from '../../types';
import type { Kernel } from '../kernel';
import {
  PROPOSAL_TEMPLATES,
  SEEDED_PROPOSAL_ID,
  TERRACE,
  type OptionTemplate,
  type ProposalTemplate,
} from '../data/proposals';

interface ProposalsArea {
  /** What each proposal's options do, by proposal id. Kept out of the Proposal, which says only what a person reads. */
  templates: Record<string, ProposalTemplate>;
}

/** What a lighting option changes on each light, as its Change lists it. */
const LIGHT_PROPERTY = 'Light settings';

/** The Guard's own route for each kind of option. */
const ROUTE: Record<ProposalKind, Pick<ActionRequest, 'requestKind' | 'action'>> = {
  'lighting-match': { requestKind: 'extension-command', action: 'maxgaffer.match-camera' },
  camera: { requestKind: 'extension-command', action: 'maxdirector.create-camera' },
  planting: { requestKind: 'typed-action', action: 'asset.merge' },
  component: { requestKind: 'typed-action', action: 'object.create' },
};

const toOption = (o: OptionTemplate): ProposalOption => ({
  id: o.id,
  name: o.name,
  summary: o.summary,
  media: o.media,
  level: o.level,
  rows: o.rows,
  costCents: o.costCents,
});

export function createProposals(k: Kernel): ProposalsMethods {
  const area = () => k.area<ProposalsArea>('proposals', () => ({ templates: {} }));

  const make = (template: ProposalTemplate, id: string, createdAt: string): Proposal => {
    const proposal: Proposal = {
      id,
      projectId: 'veranza',
      kind: template.kind,
      title: template.title,
      role: template.role,
      extensionName: template.extensionName,
      camera: template.camera,
      reference: template.reference,
      gate: template.gate,
      options: template.options.map(toOption),
      state: 'open',
      chosenOptionId: null,
      outcome: null,
      createdAt,
    };
    k.state.proposals.push(proposal);
    area().templates[id] = template;
    return proposal;
  };

  // One open lighting proposal is seeded on Veranza, so its sheet has a fixed address.
  make(PROPOSAL_TEMPLATES[0], SEEDED_PROPOSAL_ID, new Date(k.clock().getTime() - 25 * 60_000).toISOString());

  const find = (id: string): Proposal => {
    const found = k.state.proposals.find((p) => p.id === id);
    if (!found) k.fail('not-found', `There is no proposal ${id}.`);
    return found!;
  };

  const requireOpen = (proposal: Proposal): void => {
    if (proposal.state === 'chosen') k.fail('invalid-state', 'An option of this proposal was already chosen.');
    if (proposal.state === 'dismissed') k.fail('invalid-state', 'This proposal was dismissed.');
  };

  /** Sends the option through the Guard. An Add's objects are made only when the Guard answers done. */
  const run = (proposal: Proposal, option: OptionTemplate, template: ProposalTemplate): RequestOutcome => {
    const objects = k.objects(proposal.projectId);
    const lights = (option.lights ?? []).map((name) => objects.find((o) => o.name === name)?.id ?? name);
    const outcome = k.submit({
      projectId: proposal.projectId,
      role: proposal.role,
      ...ROUTE[proposal.kind],
      objectIds: proposal.kind === 'lighting-match' ? lights : undefined,
      groupName: proposal.kind === 'lighting-match' ? `Lights for ${proposal.camera ?? 'the camera'}` : undefined,
      values:
        proposal.kind === 'lighting-match'
          ? { title: `${proposal.title}: ${option.name}`, property: LIGHT_PROPERTY, before: 'As lit now', value: `Matched for ${option.name}` }
          : { name: option.adds?.[0]?.name ?? option.name },
    });
    // Each light's new value is the option's own row for it, so the Change reads as the option did.
    if (outcome.status === 'awaiting-decision' && proposal.kind === 'lighting-match') {
      const change = k.state.changes.find((c) => c.id === outcome.changeId);
      for (const item of change?.items ?? []) {
        const row = option.rows.find((r) => r.label === item.objectName);
        if (row) item.after = row.value;
      }
    }
    if (outcome.status !== 'done' || !template.layer) return outcome;
    const layer = template.layer;
    const added = k.addObjects(
      proposal.projectId,
      (option.adds ?? []).map((a) => ({ name: a.name, layer, kind: a.kind, origin: 'modelled' as const })),
    );
    k.touch(proposal.projectId, `${option.name} added on ${layer}`);
    return { ...outcome, rows: added.map((o) => ({ label: o.name, value: o.layer })) };
  };

  const registerProposal = (template: ProposalTemplate) => ({
    id: template.requestId,
    projectId: 'veranza',
    label: template.label,
    role: template.role,
    run: async (): Promise<ChatBlock[]> => {
      const proposal = make(template, k.store.nextId('other', 'prop'), k.now());
      k.store.emit(['conversation'], proposal.projectId);
      return [
        { type: 'text', text: template.text },
        { type: 'proposal', proposalId: proposal.id },
      ];
    },
  });

  for (const template of PROPOSAL_TEMPLATES) k.registerRequests(template.group, [registerProposal(template)]);

  // The terrace: the Asset and Lighting Roles add, then the Creative Director reviews before it reaches the person.
  k.registerRequests(TERRACE.group, [
    {
      id: TERRACE.requestId,
      projectId: 'veranza',
      label: TERRACE.label,
      role: 'coordinator',
      run: async (): Promise<ChatBlock[]> => {
        const project = k.project('veranza');
        for (const step of TERRACE.steps) {
          const outcome = k.submit({
            projectId: project.id,
            role: step.role,
            requestKind: 'typed-action',
            action: step.action,
            values: step.adds[0] ? { name: step.adds[0].name } : undefined,
          });
          if (outcome.status === 'refused') return [{ type: 'refusal', refusal: outcome.refusal }];
          if (step.layer && step.adds.length > 0) {
            const layer = step.layer;
            k.addObjects(project.id, step.adds.map((a) => ({ name: a.name, layer, kind: a.kind, origin: 'modelled' as const })));
          }
        }
        const plan: Plan = {
          id: k.store.nextId('other', 'plan'),
          projectId: project.id,
          sceneFileName: project.attachedScene?.fileName ?? '',
          summary: TERRACE.summary,
          steps: TERRACE.steps.map((step, i) => ({
            n: i + 1,
            text: step.text,
            role: step.role,
            level: step.level,
            requestKind: 'typed-action',
            paid: false,
            status: 'done',
          })),
        };
        k.state.plans.push(plan);
        k.touch(project.id, 'The terrace was dressed and reviewed');
        k.store.emit(['conversation', 'scene'], project.id);
        return [
          { type: 'text', text: TERRACE.text },
          { type: 'plan', planId: plan.id },
          {
            type: 'review',
            title: TERRACE.review.title,
            role: 'creative-director',
            verdict: 'worth-a-look',
            rows: TERRACE.review.rows,
          },
        ];
      },
    },
  ]);

  return {
    get: (id) => k.reply(() => find(id)),

    choose: (id, optionId) =>
      k.reply(() => {
        const proposal = find(id);
        k.requireNotArchived(proposal.projectId);
        requireOpen(proposal);
        const template = area().templates[id];
        const option = template?.options.find((o) => o.id === optionId);
        if (!option) k.fail('not-found', `There is no option ${optionId} in this proposal.`);
        const outcome = run(proposal, option!, template);
        proposal.outcome = outcome;
        // A refusal leaves the proposal open, with the reason, so it can be chosen again once the cause is gone.
        if (outcome.status !== 'refused') {
          proposal.state = 'chosen';
          proposal.chosenOptionId = option!.id;
        }
        k.store.emit(['conversation'], proposal.projectId);
        return proposal;
      }),

    dismiss: (id) =>
      k.reply(() => {
        const proposal = find(id);
        k.requireNotArchived(proposal.projectId);
        requireOpen(proposal);
        proposal.state = 'dismissed';
        k.store.emit(['conversation'], proposal.projectId);
        return proposal;
      }),
  };
}
