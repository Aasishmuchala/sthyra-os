// "More sample requests" (`?requests=1`): every scripted request for this Project, by group. Choosing one
// sends it, as a suggested request is sent, and closes the sheet once the reply is in.

import { MessageSquareText } from 'lucide-react';
import type { Project, SuggestedRequest } from '../../../../guard/types';
import { useGuardAction, useGuardQuery } from '../../../../guard/react';
import { EmptyState, QueryBoundary, Sheet, Skeleton } from '../../../../components';
import './requests.css';

export function RequestsSheet({ project, open, onClose }: { project: Project; open: boolean; onClose: () => void }) {
  const groups = useGuardQuery(
    (g) => (open ? g.conversation.sampleRequests(project.id) : Promise.resolve(undefined)),
    [project.id, open],
    [],
  );
  const send = useGuardAction(async (g, request: SuggestedRequest) => {
    await g.conversation.send(project.id, { text: request.label, suggestionId: request.id });
    return true;
  });

  if (!open) return null;

  const choose = async (request: SuggestedRequest) => {
    if (await send.run(request)) onClose();
  };

  return (
    <Sheet open onClose={onClose} title="More sample requests" label={project.name} dataSheet="requests" width={560}>
      <div className="requests">
        <p className="requests__intro">
          Each one runs against the sample Guard, as the three suggested requests do. Nothing here reaches 3ds Max.
        </p>
        {send.error && <p className="tone-danger requests__error">{send.error.message}</p>}
        <QueryBoundary query={{ ...groups, data: groups.data ?? undefined }} label="Loading the sample requests" skeleton={<Skeleton lines={8} />}>
          {(list) =>
            list.every((group) => group.requests.length === 0) ? (
              <EmptyState
                size="sm"
                icon={MessageSquareText}
                title="No sample requests"
                text="Sample requests for this Project appear here as the sample Guard learns them."
              />
            ) : (
              list
                .filter((group) => group.requests.length > 0)
                .map((group) => (
                  <section key={group.group} className="requests__group" aria-label={group.group}>
                    <h3 className="label requests__group-title">{group.group}</h3>
                    <ul className="requests__list">
                      {group.requests.map((request) => (
                        <li key={request.id}>
                          <button
                            type="button"
                            className="requests__item"
                            disabled={send.pending}
                            onClick={() => void choose(request)}
                          >
                            {request.label}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))
            )
          }
        </QueryBoundary>
      </div>
    </Sheet>
  );
}
