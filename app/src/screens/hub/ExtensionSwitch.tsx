// Switching an Extension on or off. Switching off asks first when Changes of it are waiting for approval,
// because approving one is then refused. Used by the Hub's list and by the Extension sheet.

import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useGuard, useGuardAction, useGuardQuery } from '../../guard/react';
import { ConfirmDialog } from '../../components';
import { waitingSentence } from './hubText';

type Waiting = { id: string; title: string }[];

/** A Change's id as a link to its approval sheet in its Project's Chat (plan N1). */
export function ChangeLink({ changeId, children }: { changeId: string; children?: ReactNode }) {
  const query = useGuardQuery((g) => g.changes.get(changeId), [changeId], []);
  const text = children ?? changeId;
  if (!query.data) return <span className="num">{text}</span>;
  return (
    <Link className="text-link" to={`/projects/${encodeURIComponent(query.data.projectId)}/chat?change=${encodeURIComponent(changeId)}`}>
      {text}
    </Link>
  );
}

export function useExtensionSwitch() {
  const guard = useGuard();
  const setEnabled = useGuardAction((g, id: string, enabled: boolean) => g.hub.setExtensionEnabled(id, enabled));
  const [asking, setAsking] = useState<{ id: string; name: string; waiting: Waiting } | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);

  const apply = async (id: string, enabled: boolean) => {
    setPendingId(id);
    await setEnabled.run(id, enabled);
    setPendingId(null);
  };

  /** Switches it on at once; switching off asks first when Changes wait on it. */
  const request = async (id: string, name: string, enabled: boolean, known?: Waiting) => {
    if (enabled) return apply(id, true);
    let waiting = known;
    if (!waiting) {
      setPendingId(id);
      waiting = await guard.hub.extension(id).then(
        (d) => d.waitingChanges,
        () => [],
      );
      setPendingId(null);
    }
    if (waiting.length > 0) setAsking({ id, name, waiting });
    else await apply(id, false);
  };

  const dialog = (
    <ConfirmDialog
      open={asking !== null}
      title={asking ? `Switch ${asking.name} off?` : ''}
      tone="danger"
      confirmLabel="Switch it off"
      pending={setEnabled.pending}
      onCancel={() => setAsking(null)}
      onConfirm={async () => {
        if (!asking) return;
        await apply(asking.id, false);
        setAsking(null);
      }}
      body={
        asking && (
          <div className="hub-confirm">
            <p>{waitingSentence(asking.waiting.length)}</p>
            <ul className="hub-confirm__list">
              {asking.waiting.map((c) => (
                <li key={c.id}>
                  <ChangeLink changeId={c.id} /> {c.title}
                </li>
              ))}
            </ul>
          </div>
        )
      }
    />
  );

  return { request, dialog, pendingId, error: setEnabled.error };
}
