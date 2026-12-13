// The proposal sheet (`?proposal=`): the reference, the gate sentence, the options side by side, and the
// person's choice. A lighting option becomes a Change and hands over to its approval; an Add shows what it added.

import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { Check } from 'lucide-react';
import type { Project, Proposal, ProposalOption } from '../../../../guard/types';
import { archivedReason, proposalKindLabels, proposalStateLabels } from '../../../../guard/labels';
import { useGuardAction, useGuardQuery } from '../../../../guard/react';
import {
  Button,
  EmptyState,
  LevelTag,
  Money,
  Notice,
  Picture,
  QueryBoundary,
  RoleTag,
  Sheet,
  Skeleton,
  Tag,
  useToast,
  When,
} from '../../../../components';
import './proposals.css';
import { useProject } from '../../../../shell/WorkspaceLayout';

function OptionCard({
  proposal,
  option,
  pending,
  onChoose,
}: {
  proposal: Proposal;
  option: ProposalOption;
  pending: boolean;
  onChoose: (optionId: string) => void;
}) {
  const project = useProject();
  const chosen = proposal.chosenOptionId === option.id;
  const changes = option.level === 'change';
  return (
    <article
      className={['proposal-option', chosen ? 'is-chosen' : ''].filter(Boolean).join(' ')}
      aria-label={option.name}
      data-option-id={option.id}
    >
      {option.media && <Picture media={option.media} ratio="4/3" placeholderLabel={option.name} />}
      <div className="proposal-option__head">
        <h4 className="proposal-option__name">{option.name}</h4>
        <LevelTag level={option.level} />
        {chosen && (
          <Tag tone="ok" icon={Check}>
            Chosen
          </Tag>
        )}
      </div>
      <p className="proposal-option__summary">{option.summary}</p>
      <table className="proposal-option__rows" aria-label={changes ? 'What it changes' : 'What it adds'}>
        <caption className="label">{changes ? 'What it changes' : 'What it adds'}</caption>
        <tbody>
          {option.rows.map((row) => (
            <tr key={row.label}>
              <th scope="row">{row.label}</th>
              <td>{row.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="proposal-option__foot">
        <span className="proposal-option__cost">{option.costCents > 0 ? <Money cents={option.costCents} /> : 'No cost'}</span>
        {proposal.state === 'open' && (
          <Button size="sm" variant="secondary" onClick={() => onChoose(option.id)} disabled={pending} disabledReason={archivedReason(project)}>
            Choose this option
          </Button>
        )}
      </div>
    </article>
  );
}

function Outcome({ project, proposal, onOpenChange }: { project: Project; proposal: Proposal; onOpenChange: (id: string) => void }) {
  const outcome = proposal.outcome;
  if (proposal.state === 'dismissed') {
    return <p className="proposal-sheet__settled">Dismissed. Nothing was added or changed.</p>;
  }
  if (!outcome) return null;
  if (outcome.status === 'refused') {
    return (
      <div role="alert">
        <Notice
          tone="danger"
          title="Refused by the Guard"
          actions={
            outcome.refusal.code === 'extension-off' ? (
              <Link className="text-link" to="/hub">
                Open the Hub
              </Link>
            ) : outcome.refusal.code === 'locked-set' ? (
              <Link className="text-link" to={`/projects/${project.id}/rules`}>
                Open Rules
              </Link>
            ) : undefined
          }
        >
          {outcome.refusal.reason}
        </Notice>
      </div>
    );
  }
  if (outcome.status === 'done') {
    return (
      <Notice tone="info" title="Added. Nothing that existed was altered.">
        <ul className="proposal-sheet__added" aria-label="Added">
          {outcome.rows.map((row) => (
            <li key={row.label}>
              <span className="proposal-sheet__added-name">{row.label}</span>
              <span className="proposal-sheet__added-layer">{row.value}</span>
            </li>
          ))}
        </ul>
        <p className="proposal-sheet__undo">To remove them, ask in Chat to set them aside.</p>
      </Notice>
    );
  }
  if (outcome.status === 'quoted') {
    return <p className="proposal-sheet__settled">Chosen. A Quote waits in the conversation.</p>;
  }
  return (
    <div className="proposal-sheet__change">
      <p className="proposal-sheet__settled">
        {outcome.status === 'applied-under-standing-approval'
          ? 'Chosen, and applied under your Standing Approval.'
          : 'Chosen. It is a Change, so it waits for your decision.'}
      </p>
      <Button size="sm" variant="secondary" onClick={() => onOpenChange(outcome.changeId)}>
        Open the Change
      </Button>
    </div>
  );
}

function Body({
  project,
  proposal,
  pending,
  onChoose,
  onOpenChange,
}: {
  project: Project;
  proposal: Proposal;
  pending: boolean;
  onChoose: (optionId: string) => void;
  onOpenChange: (id: string) => void;
}) {
  return (
    <div className="proposal-sheet">
      <div className="proposal-sheet__intro">
        <p className="proposal-sheet__who">
          Offered by <RoleTag role={proposal.role} />
          {proposal.extensionName && <> through {proposal.extensionName}</>}
          {proposal.camera && <> for camera {proposal.camera}</>}
          <span aria-hidden> · </span>
          <When iso={proposal.createdAt} />
        </p>
        {proposal.state === 'open' && (
          <p className="proposal-sheet__rule">A proposal never runs by itself. Choose one option, or dismiss it.</p>
        )}
      </div>

      {proposal.gate && <Notice tone="warning">{proposal.gate}</Notice>}

      <Outcome project={project} proposal={proposal} onOpenChange={onOpenChange} />

      {proposal.reference && (
        <figure className="proposal-sheet__reference">
          <Picture media={proposal.reference} ratio="16/9" placeholderLabel="Reference" />
          <figcaption className="proposal-sheet__caption">{proposal.reference.alt}</figcaption>
        </figure>
      )}

      {proposal.options.length === 0 ? (
        <EmptyState size="sm" title="No options" text="The options appear here once the Role has prepared them." />
      ) : (
        <div className="proposal-sheet__options" role="list" aria-label="Options">
          {proposal.options.map((option) => (
            <div role="listitem" key={option.id}>
              <OptionCard proposal={proposal} option={option} pending={pending} onChoose={onChoose} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ProposalSheet({
  project,
  proposalId,
  onClose,
  onOpenChange,
}: {
  project: Project;
  proposalId: string | null;
  onClose: () => void;
  /** Hands over to a Change's approval sheet. */
  onOpenChange: (changeId: string) => void;
}) {
  const toast = useToast();
  const query = useGuardQuery((g) => (proposalId ? g.proposals.get(proposalId) : Promise.resolve(null)), [proposalId], ['conversation']);
  const choose = useGuardAction((g, id: string, optionId: string) => g.proposals.choose(id, optionId));
  const dismiss = useGuardAction((g, id: string) => g.proposals.dismiss(id));

  useEffect(() => {
    choose.clearError();
    dismiss.clearError();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proposalId]);

  const proposal = query.data && query.data.id === proposalId ? query.data : null;
  const notHere =
    proposalId !== null &&
    ((query.state === 'error' && query.error?.code === 'not-found') || (proposal !== null && proposal.projectId !== project.id));

  // An unknown id: say so once per visit and remove the parameter, as the approval sheet does.
  const reported = useRef<string | null>(null);
  useEffect(() => {
    if (proposalId === null) reported.current = null;
  }, [proposalId]);
  useEffect(() => {
    if (!notHere || reported.current === proposalId) return;
    reported.current = proposalId;
    toast.show('That proposal is not in this Project.', 'danger');
    onClose();
  }, [notHere, proposalId, toast, onClose]);

  if (proposalId === null || notHere) return null;

  const doChoose = async (optionId: string) => {
    if (!proposal) return;
    const result = await choose.run(proposal.id, optionId);
    if (!result) return;
    const outcome = result.outcome;
    if (outcome && (outcome.status === 'awaiting-decision' || outcome.status === 'applied-under-standing-approval')) {
      onOpenChange(outcome.changeId);
    }
  };
  const doDismiss = async () => {
    if (!proposal) return;
    const result = await dismiss.run(proposal.id);
    if (result) toast.show('Dismissed. Nothing was added or changed.');
  };

  const pending = choose.pending || dismiss.pending;
  const error = choose.error ?? dismiss.error;

  return (
    <Sheet
      open
      onClose={onClose}
      title={proposal?.title ?? 'Proposal'}
      label={
        proposal
          ? `Proposal · ${proposalKindLabels[proposal.kind]} · ${proposalStateLabels[proposal.state]}`
          : 'Proposal'
      }
      dataSheet="proposal"
      width={920}
      className="proposal-sheet-frame"
      footer={
        proposal && proposal.state === 'open' ? (
          <>
            <span className="proposal-sheet__foot-note">Choosing sends that option to the Guard. Nothing is sent before.</span>
            {error && <span className="tone-danger proposal-sheet__foot-error">{error.message}</span>}
            <Button
              variant="secondary"
              onClick={doDismiss}
              pending={dismiss.pending}
              disabled={pending && !dismiss.pending}
              disabledReason={archivedReason(project)}
            >
              Dismiss
            </Button>
          </>
        ) : undefined
      }
    >
      <QueryBoundary query={{ ...query, data: proposal ?? undefined }} label="Loading the proposal" skeleton={<Skeleton lines={6} />}>
        {(p) => <Body project={project} proposal={p} pending={pending} onChoose={doChoose} onOpenChange={onOpenChange} />}
      </QueryBoundary>
    </Sheet>
  );
}
