// The conversation: messages from the person, from Roles and from the Guard, and every kind of chat block.

import { useEffect, useLayoutEffect, useRef } from 'react';
import { Link } from 'react-router';
import {
  ArrowRight,
  Check,
  CircleAlert,
  CircleDashed,
  CircleDot,
  CircleSlash,
  Clock3,
  MessageSquareText,
  Paperclip,
  ShieldCheck,
  Undo2,
  X,
} from 'lucide-react';
import type { Change, ChatBlock, ChatMessage, Conversation, PlanStep, Project, Quote, RoleId } from '../../../guard/types';
import { useGuardAction } from '../../../guard/react';
import { changeActionLabels, outputLabels, requestKindLabels } from '../../../guard/labels';
import { percentOfCap } from '../../../guard/money';
import { formatUsd } from '../../../lib/format';
import {
  Button,
  ChangeStateTag,
  EmptyState,
  LevelTag,
  Money,
  Notice,
  OutputLabelTag,
  Picture,
  RoleTag,
  Tag,
  When,
} from '../../../components';
import { ProposalCard } from './proposals/ProposalCard';
import { SaveAsWorkflow, WorkflowRunCard } from './requests/WorkflowParts';
import './Messages.css';

const MAX_ITEMS = 4;

/** The button a Change card shows for each state (C13). */
export function changeButtonLabel(change: Change): string {
  return changeActionLabels[change.state];
}

const STEP_STATUS: Record<PlanStep['status'], { text: string; icon: typeof Check }> = {
  done: { text: 'Done', icon: Check },
  running: { text: 'Running', icon: CircleDot },
  waiting: { text: 'Waiting for you', icon: Clock3 },
  pending: { text: 'Not started', icon: CircleDashed },
  stopped: { text: 'Stopped', icon: CircleSlash },
  reversed: { text: 'Reversed', icon: Undo2 },
};

function PlanCard({ conversation, planId }: { conversation: Conversation; planId: string }) {
  const plan = conversation.plans[planId];
  if (!plan) return null;
  return (
    <div className="chat-card plan-card" data-block="plan">
      <div className="chat-card__head">
        <span className="chat-card__kicker label">Plan</span>
        <span className="chat-card__scene">{plan.sceneFileName}</span>
      </div>
      <ol className="plan-card__steps">
        {plan.steps.map((step) => {
          const status = STEP_STATUS[step.status];
          const Icon = status.icon;
          return (
            <li key={step.n} className={`plan-step plan-step--${step.status}`}>
              <span className="plan-step__n num">{step.n}</span>
              <div className="plan-step__main">
                <span className="plan-step__text">{step.text}</span>
                <span className="plan-step__tags">
                  <RoleTag role={step.role} />
                  <LevelTag level={step.level} />
                  <span className="plan-step__kind">{requestKindLabels[step.requestKind]}</span>
                  {step.paid && <span className="plan-step__paid">Paid</span>}
                </span>
              </div>
              <span className="plan-step__status">
                <Icon size={13} strokeWidth={2} aria-hidden />
                {status.text}
              </span>
            </li>
          );
        })}
      </ol>
      <div className="chat-card__foot plan-card__foot">
        <span>Two decisions are yours: permission to try, and Keep or Reverse on the result.</span>
        <SaveAsWorkflow planId={plan.id} suggestedName={plan.summary} />
      </div>
    </div>
  );
}

/** N8-r1. */
const REVIEW_SENTENCE = 'Advice only. It never blocks a render and never changes the scene.';

function ReviewCard({
  title,
  role,
  verdict,
  rows,
}: {
  title: string;
  role: RoleId;
  verdict: 'passes' | 'worth-a-look';
  rows: { label: string; value: string }[];
}) {
  return (
    <div className="review-card" data-block="review" data-verdict={verdict}>
      <div className="review-card__head">
        <span className="chat-card__kicker label">Review</span>
        <span className="review-card__title">{title}</span>
        <RoleTag role={role} />
        {verdict === 'passes' ? (
          <Tag tone="ok" icon={Check}>
            Passes
          </Tag>
        ) : (
          <Tag tone="warning" icon={CircleAlert}>
            Worth a look
          </Tag>
        )}
      </div>
      <table className="look-result__table">
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              <th scope="row">{row.label}</th>
              <td>{row.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="review-card__note">{REVIEW_SENTENCE}</p>
    </div>
  );
}

function QuoteCard({ project, quote }: { project: Project; quote: Quote }) {
  const accept = useGuardAction((g, id: string) => g.decisions.acceptQuote(id));
  const decline = useGuardAction((g, id: string) => g.decisions.declineQuote(id));
  const error = accept.error ?? decline.error;
  return (
    <div className="chat-card quote-card" data-block="quote" data-quote-id={quote.id} data-quote-state={quote.state}>
      <div className="quote-card__top">
        <div className="quote-card__what">
          <span className="chat-card__kicker label">Quote</span>
          <span className="quote-card__label">{quote.label}</span>
          <span className="quote-card__via">Through {quote.connectorName}</span>
        </div>
        <div className="quote-card__price">
          <Money cents={quote.amountCents} className="quote-card__amount" />
          <span className="quote-card__note">Quoted before it runs</span>
        </div>
      </div>
      {quote.state === 'awaiting' && (
        <>
          {quote.warning && (
            <p className="tone-warning quote-card__warning">
              This takes {project.name} to {percentOfCap(quote.spendAfterCents, quote.capCents)}% of its{' '}
              {formatUsd(quote.capCents)} monthly cap.
            </p>
          )}
          <div className="quote-card__actions">
            <Button variant="primary" size="sm" onClick={() => accept.run(quote.id)} pending={accept.pending} disabled={decline.pending}>
              Run for {formatUsd(quote.amountCents)}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => decline.run(quote.id)} pending={decline.pending} disabled={accept.pending}>
              Not now
            </Button>
          </div>
        </>
      )}
      {quote.state === 'ran' && (
        <p className="quote-card__result">
          <Check size={13} strokeWidth={2} aria-hidden />
          Accepted by {quote.decidedBy?.name ?? 'a person'} · charged {formatUsd(quote.amountCents)}
        </p>
      )}
      {quote.state === 'declined' && <p className="quote-card__result tone-muted">Not run.</p>}
      {error && <p className="tone-danger quote-card__error">{error.message}</p>}
    </div>
  );
}

export function ChangeCard({ change, onOpen }: { change: Change; onOpen: (id: string) => void }) {
  const shown = change.items.slice(0, MAX_ITEMS);
  const more = change.items.length - shown.length;
  const primary = change.state === 'awaiting-approval' || change.state === 'awaiting-verdict';
  return (
    <div className="chat-card change-card" data-block="change" data-change-id={change.id} data-change-state={change.state}>
      <div className="change-card__head">
        <div className="change-card__titles">
          <span className="chat-card__kicker label">Change · {change.id}</span>
          <span className="change-card__title">{change.title}</span>
          <span className="chat-card__scene">{change.sceneFileName}</span>
        </div>
        <ChangeStateTag state={change.state} />
      </div>
      {shown.length > 0 ? (
        <ul className="change-card__items">
          {shown.map((item) => (
            <li key={item.objectId + item.property} className="change-card__item">
              <span className="change-card__object">{item.objectName}</span>
              <span className="change-card__values">
                <span className="change-card__before">{item.before}</span>
                <ArrowRight size={12} strokeWidth={2} aria-label="becomes" />
                <span className="change-card__after">{item.after}</span>
              </span>
            </li>
          ))}
          {more > 0 && <li className="change-card__more">and {more} more</li>}
        </ul>
      ) : change.script ? (
        <p className="change-card__script">
          {change.script.statedPurpose}{' '}
          <span className="tone-muted">
            {change.script.language === 'python' ? 'Python' : 'MAXScript'} · {change.script.lineCount}{' '}
            {change.script.lineCount === 1 ? 'line' : 'lines'}
          </span>
        </p>
      ) : null}
      {change.approvalVia === 'standing-approval' && (
        <p className="change-card__standing">Applied under your Standing Approval.</p>
      )}
      <div className="change-card__foot">
        <span className="change-card__cost">{change.costCents > 0 ? <>Cost <Money cents={change.costCents} /></> : null}</span>
        <Button variant={primary ? 'primary' : 'secondary'} size="sm" onClick={() => onOpen(change.id)}>
          {changeButtonLabel(change)}
        </Button>
      </div>
    </div>
  );
}

function Block({
  block,
  project,
  conversation,
  onOpenChange,
  onOpenProposal,
}: {
  block: ChatBlock;
  project: Project;
  conversation: Conversation;
  onOpenChange: (id: string) => void;
  onOpenProposal: (id: string) => void;
}) {
  switch (block.type) {
    case 'text':
      return <p className="msg__text">{block.text}</p>;
    case 'attachment':
      return (
        <div className="msg-attachment" data-block="attachment">
          <div className="msg-attachment__picture">
            <Picture media={block.media} ratio="4/3" placeholderLabel={block.fileName} />
          </div>
          <div className="msg-attachment__meta">
            <Paperclip size={12} strokeWidth={2} aria-hidden />
            <span className="msg-attachment__name">{block.fileName}</span>
            {block.withheldFromAi && <Tag tone="warning">Withheld from the AI</Tag>}
          </div>
        </div>
      );
    case 'plan':
      return <PlanCard conversation={conversation} planId={block.planId} />;
    case 'quote': {
      const quote = conversation.quotes[block.quoteId];
      return quote ? <QuoteCard project={project} quote={quote} /> : null;
    }
    case 'change': {
      const change = conversation.changes[block.changeId];
      return change ? <ChangeCard change={change} onOpen={onOpenChange} /> : null;
    }
    case 'look-result':
      return (
        <div className="look-result" data-block="look-result">
          <div className="look-result__head">
            <span className="look-result__title">{block.title}</span>
            <LevelTag level="look" />
            <span className="look-result__note">No approval needed</span>
          </div>
          <table className="look-result__table">
            <tbody>
              {block.rows.map((row, i) => (
                <tr key={i}>
                  <th scope="row">{row.label}</th>
                  <td>{row.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'refusal':
      return (
        <Notice
          tone="danger"
          title="Refused by the Guard"
          className="msg-refusal"
          actions={
            block.refusal.code === 'locked-set' ? (
              <Link className="text-link" to={`/projects/${project.id}/rules`}>
                Open Rules
              </Link>
            ) : undefined
          }
        >
          {block.refusal.reason}
        </Notice>
      );
    case 'outcome': {
      const Icon = block.verdict === 'kept' ? Check : block.verdict === 'reversed' ? Undo2 : X;
      return (
        <p className={`msg-outcome msg-outcome--${block.verdict}`} data-block="outcome" data-verdict={block.verdict}>
          <Icon size={14} strokeWidth={2} aria-hidden />
          <span>{block.text}</span>
        </p>
      );
    }
    case 'picture':
      return (
        <figure className="msg-picture" data-block="picture">
          <Picture
            media={block.media}
            ratio="16/9"
            watermark={block.label === 'concept' ? outputLabels.concept : undefined}
            placeholderLabel={block.caption}
          />
          <figcaption className="msg-picture__caption">
            <OutputLabelTag label={block.label} />
            <span>{block.caption}</span>
          </figcaption>
        </figure>
      );
    case 'notice':
      return <Notice tone={block.tone}>{block.text}</Notice>;
    case 'proposal': {
      const proposal = conversation.proposals[block.proposalId];
      return proposal ? <ProposalCard proposal={proposal} onOpen={onOpenProposal} /> : null;
    }
    case 'review':
      return <ReviewCard title={block.title} role={block.role} verdict={block.verdict} rows={block.rows} />;
    case 'workflow-run':
      return <WorkflowRunCard runId={block.runId} />;
  }
}

function Author({ message }: { message: ChatMessage }) {
  const { author } = message;
  if (author.kind === 'person') {
    return (
      <div className="msg__author">
        <span className="msg__who">{author.person.name}</span>
        <When iso={message.at} className="msg__when" />
      </div>
    );
  }
  if (author.kind === 'role') {
    return (
      <div className="msg__author">
        <RoleTag role={author.role} />
        <When iso={message.at} className="msg__when" />
      </div>
    );
  }
  return (
    <div className="msg__author">
      <span className="msg__guard">
        <ShieldCheck size={13} strokeWidth={2} aria-hidden />
        Guard
      </span>
      <When iso={message.at} className="msg__when" />
    </div>
  );
}

export function MessageList({
  project,
  conversation,
  onOpenChange,
  onOpenProposal,
}: {
  project: Project;
  conversation: Conversation;
  onOpenChange: (id: string) => void;
  onOpenProposal: (id: string) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const columnRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const count = conversation.messages.length;

  // Scroll to the newest message on load and whenever one arrives.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    stickRef.current = true;
    el.scrollTop = el.scrollHeight;
  }, [count, project.id]);

  // Pictures load after the first layout, and the suggestions below arrive later and shrink this box
  // (more so at narrow widths, where they wrap). While the person has not scrolled up, keep the newest in view.
  useEffect(() => {
    const el = scrollRef.current;
    const column = columnRef.current;
    if (!el || !column || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => {
      if (stickRef.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(column);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const onScroll = () => {
    const el = scrollRef.current;
    if (el) stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
  };

  return (
    <div className="messages" ref={scrollRef} onScroll={onScroll}>
      <div className="messages__column" ref={columnRef}>
        {count === 0 ? (
          <EmptyState
            className="messages__empty"
            icon={MessageSquareText}
            title={`Start ${project.name}`}
            text="Ask for something in the scene, or try one of the suggested requests below. Reading the scene never needs your approval; any Change waits for your decision."
          />
        ) : (
          <ol className="messages__list" aria-label="Messages">
            {conversation.messages.map((message) => (
              <li
                key={message.id}
                className={`msg msg--${message.author.kind}`}
                data-message-id={message.id}
                data-author={message.author.kind}
              >
                <Author message={message} />
                <div className="msg__body">
                  {message.blocks.map((block, i) => (
                    <Block
                      key={i}
                      block={block}
                      project={project}
                      conversation={conversation}
                      onOpenChange={onOpenChange}
                      onOpenProposal={onOpenProposal}
                    />
                  ))}
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
