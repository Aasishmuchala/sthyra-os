// The Chat tab: Project Explorer on the left, the conversation in the centre, 3ds Max and Tasks on the right.
// Search parameters: `change` opens a Change's sheet, `proposal` a proposal's, `requests=1` "More sample
// requests", `draft` fills the composer once, and `max=attach` opens the attach sheet (titled "Switch" when a scene
// is attached), whether or not the right column is open. `quote` scrolls to that Quote's card and marks it.

import { useCallback, useEffect } from 'react';
import { useSearchParams } from 'react-router';
import { PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen } from 'lucide-react';
import { IconButton, Screen, useUnknownParam } from '../../../components';
import { useGuardQuery } from '../../../guard/react';
import { usePersistentState } from '../../../lib/usePersistentState';
import { useProject } from '../../../shell/WorkspaceLayout';
import { ExplorerPanel } from './ExplorerPanel';
import { MaxTasksPanel } from './MaxTasksPanel';
import { MessageList } from './Messages';
import { Composer } from './Composer';
import { DecisionSheet } from './DecisionSheet';
import { ProposalSheet } from './proposals/ProposalSheet';
import { RequestsSheet } from './requests/RequestsSheet';
import { AttachSheet } from './max/AttachSheet';
import './ChatTab.css';

export function ChatTab() {
  const project = useProject();
  const conversation = useGuardQuery((g) => g.conversation.get(project.id), [project.id], ['conversation', 'changes']);
  const [leftOpen, setLeftOpen] = usePersistentState('sthyra-os.chat.explorer-open', true);
  const [rightOpen, setRightOpen] = usePersistentState('sthyra-os.chat.max-open', true);
  const [params, setParams] = useSearchParams();
  const changeId = params.get('change');
  const proposalId = params.get('proposal');
  const requestsOpen = params.get('requests') === '1';
  const draft = params.get('draft');
  const max = params.get('max');
  const quoteId = params.get('quote');

  /** Sets or removes search parameters, keeping the rest. */
  const patch = useCallback(
    (values: Record<string, string | null>, replace = false) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [key, value] of Object.entries(values)) {
            if (value === null) next.delete(key);
            else next.set(key, value);
          }
          return next;
        },
        { replace },
      );
    },
    [setParams],
  );

  const openChange = useCallback((id: string) => patch({ change: id }), [patch]);
  const closeChange = useCallback(() => patch({ change: null }, true), [patch]);
  const openProposal = useCallback((id: string) => patch({ proposal: id }), [patch]);
  const closeProposal = useCallback(() => patch({ proposal: null }, true), [patch]);
  // A chosen lighting option is a Change: the proposal sheet hands over to its approval.
  const handOver = useCallback((id: string) => patch({ proposal: null, change: id }, true), [patch]);
  const openRequests = useCallback(() => patch({ requests: '1' }), [patch]);
  const closeRequests = useCallback(() => patch({ requests: null }, true), [patch]);
  const draftUsed = useCallback(() => patch({ draft: null }, true), [patch]);
  const openAttach = useCallback(() => patch({ max: 'attach' }), [patch]);
  const closeAttach = useCallback(() => patch({ max: null }, true), [patch]);

  // `attach` is the only value of `max`; anything else names nothing and removes itself.
  useEffect(() => {
    if (max !== null && max !== 'attach') patch({ max: null }, true);
  }, [max, patch]);

  const data = conversation.data?.projectId === project.id ? conversation.data : undefined;

  // A Quote named in the address: scroll to its card and mark it; an id this Chat does not hold is said once.
  const dropQuote = useCallback(() => patch({ quote: null }, true), [patch]);
  const quoteKnown = Boolean(quoteId && data?.quotes[quoteId]);
  useUnknownParam(quoteId, Boolean(quoteId && data && !quoteKnown), 'That Quote is not in this Project’s Chat.', dropQuote);
  useEffect(() => {
    if (!quoteId || !quoteKnown) return;
    const card = document.querySelector<HTMLElement>(`[data-quote-id="${CSS.escape(quoteId)}"]`);
    if (!card) return;
    document.querySelectorAll('.quote-card.is-pointed').forEach((el) => el.classList.remove('is-pointed'));
    card.classList.add('is-pointed');
    card.scrollIntoView?.({ block: 'center' });
  }, [quoteId, quoteKnown]);
  const state = conversation.state === 'error' ? 'error' : data ? 'ready' : 'loading';

  return (
    <Screen id="chat" state={state} scroll={false} error={conversation.error}>
      <div
        className={['chat', leftOpen ? 'has-left' : 'is-left-collapsed', rightOpen ? 'has-right' : 'is-right-collapsed'].join(' ')}
      >
        {leftOpen ? (
          <aside className="chat__side chat__side--left" aria-label="Project Explorer">
            <div className="chat__side-head">
              <h2 className="chat__side-title">Project Explorer</h2>
              <IconButton size="sm" label="Collapse Project Explorer" icon={PanelLeftClose} onClick={() => setLeftOpen(false)} />
            </div>
            <ExplorerPanel project={project} />
          </aside>
        ) : (
          <div className="chat__rail chat__rail--left">
            <IconButton label="Expand Project Explorer" icon={PanelLeftOpen} onClick={() => setLeftOpen(true)} />
          </div>
        )}

        <section className="chat__centre" aria-label="Conversation">
          {data && <MessageList project={project} conversation={data} onOpenChange={openChange} onOpenProposal={openProposal} />}
          <Composer project={project} draft={data ? draft : null} onDraftUsed={draftUsed} onMoreRequests={openRequests} />
        </section>

        {rightOpen ? (
          <aside className="chat__side chat__side--right" aria-label="3ds Max and Tasks">
            <div className="chat__side-head">
              <h2 className="chat__side-title">Max and Tasks</h2>
              <IconButton size="sm" label="Collapse Max and Tasks" icon={PanelRightClose} onClick={() => setRightOpen(false)} />
            </div>
            <MaxTasksPanel project={project} onAttach={openAttach} />
          </aside>
        ) : (
          <div className="chat__rail chat__rail--right">
            <IconButton label="Expand Max and Tasks" icon={PanelRightOpen} onClick={() => setRightOpen(true)} />
          </div>
        )}
      </div>
      <DecisionSheet project={project} changeId={changeId} onClose={closeChange} />
      <ProposalSheet project={project} proposalId={proposalId} onClose={closeProposal} onOpenChange={handOver} />
      <RequestsSheet project={project} open={requestsOpen} onClose={closeRequests} />
      <AttachSheet project={project} open={max === 'attach'} onClose={closeAttach} />
    </Screen>
  );
}
