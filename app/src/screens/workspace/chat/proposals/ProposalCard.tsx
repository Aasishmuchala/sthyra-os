// A proposal in the conversation: who offers it, what kind, how many options, and whether it was decided.

import { Lightbulb } from 'lucide-react';
import type { Proposal } from '../../../../guard/types';
import { proposalKindLabels, proposalStateLabels } from '../../../../guard/labels';
import { Button, RoleTag, Tag, type TagProps } from '../../../../components';
import './proposals.css';

const STATE_TONES: Record<Proposal['state'], TagProps['tone']> = {
  open: 'warning',
  chosen: 'ok',
  dismissed: 'neutral',
};

export function ProposalCard({ proposal, onOpen }: { proposal: Proposal; onOpen: (id: string) => void }) {
  const n = proposal.options.length;
  const chosen = proposal.options.find((o) => o.id === proposal.chosenOptionId);
  return (
    <div className="chat-card proposal-card" data-block="proposal" data-proposal-id={proposal.id} data-proposal-state={proposal.state}>
      <div className="proposal-card__head">
        <div className="proposal-card__titles">
          <span className="chat-card__kicker label">Proposal · {proposalKindLabels[proposal.kind]}</span>
          <span className="proposal-card__title">{proposal.title}</span>
          <span className="proposal-card__meta">
            <RoleTag role={proposal.role} />
            {proposal.extensionName && <span>{proposal.extensionName}</span>}
            {proposal.camera && <span>Camera {proposal.camera}</span>}
          </span>
        </div>
        <Tag tone={STATE_TONES[proposal.state]}>{proposalStateLabels[proposal.state]}</Tag>
      </div>
      <ul className="proposal-card__options" aria-label="Options">
        {proposal.options.map((option) => (
          <li key={option.id} className={option.id === proposal.chosenOptionId ? 'is-chosen' : undefined}>
            {option.name}
          </li>
        ))}
      </ul>
      <div className="proposal-card__foot">
        <span className="proposal-card__count">
          <Lightbulb size={13} strokeWidth={2} aria-hidden />
          {proposal.state === 'chosen' && chosen
            ? `Chosen: ${chosen.name}`
            : proposal.state === 'dismissed'
              ? 'Dismissed. Nothing was added or changed.'
              : `${n} ${n === 1 ? 'option' : 'options'}. Nothing runs until you choose.`}
        </span>
        <Button variant={proposal.state === 'open' ? 'primary' : 'secondary'} size="sm" onClick={() => onOpen(proposal.id)}>
          {proposal.state === 'open' ? 'Review the options' : 'View the proposal'}
        </Button>
      </div>
    </div>
  );
}
