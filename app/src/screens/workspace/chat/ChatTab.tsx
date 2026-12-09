// The Chat tab: Project Explorer on the left, the conversation in the centre, 3ds Max and Tasks on the right.
// The search parameter `change` selects the Change whose sheet is open.

import { useCallback } from 'react';
import { useSearchParams } from 'react-router';
import { PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen } from 'lucide-react';
import { IconButton, Screen } from '../../../components';
import { useGuardQuery } from '../../../guard/react';
import { usePersistentState } from '../../../lib/usePersistentState';
import { useProject } from '../../../shell/WorkspaceLayout';
import { ExplorerPanel } from './ExplorerPanel';
import { MaxTasksPanel } from './MaxTasksPanel';
import { MessageList } from './Messages';
import { Composer } from './Composer';
import { DecisionSheet } from './DecisionSheet';
import './ChatTab.css';

export function ChatTab() {
  const project = useProject();
  const conversation = useGuardQuery((g) => g.conversation.get(project.id), [project.id], ['conversation', 'changes']);
  const [leftOpen, setLeftOpen] = usePersistentState('sthyra-os.chat.explorer-open', true);
  const [rightOpen, setRightOpen] = usePersistentState('sthyra-os.chat.max-open', true);
  const [params, setParams] = useSearchParams();
  const changeId = params.get('change');

  const openChange = useCallback(
    (id: string) => {
      setParams((prev) => {
        const next = new URLSearchParams(prev);
        next.set('change', id);
        return next;
      });
    },
    [setParams],
  );

  const closeChange = useCallback(() => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('change');
        return next;
      },
      { replace: true },
    );
  }, [setParams]);

  const data = conversation.data?.projectId === project.id ? conversation.data : undefined;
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
          {data && <MessageList project={project} conversation={data} onOpenChange={openChange} />}
          <Composer project={project} />
        </section>

        {rightOpen ? (
          <aside className="chat__side chat__side--right" aria-label="3ds Max and Tasks">
            <div className="chat__side-head">
              <h2 className="chat__side-title">Max and Tasks</h2>
              <IconButton size="sm" label="Collapse Max and Tasks" icon={PanelRightClose} onClick={() => setRightOpen(false)} />
            </div>
            <MaxTasksPanel project={project} />
          </aside>
        ) : (
          <div className="chat__rail chat__rail--right">
            <IconButton label="Expand Max and Tasks" icon={PanelRightOpen} onClick={() => setRightOpen(true)} />
          </div>
        )}
      </div>
      <DecisionSheet project={project} changeId={changeId} onClose={closeChange} />
    </Screen>
  );
}
