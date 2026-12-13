// The session on the Attached Scene: when it started, the Recovery Point taken at its start, End session,
// and the Standing Approvals that last until it ends.

import { useState } from 'react';
import { Link } from 'react-router';
import type { Project, Session } from '../../../../guard/types';
import { useGuardAction, type GuardQuery } from '../../../../guard/react';
import { changeKindLabels } from '../../../../guard/labels';
import { plural } from '../../../../lib/format';
import { Button, ConfirmDialog, QueryBoundary, Skeleton, Tag, useToast, When } from '../../../../components';
import { recoveryPointAddress } from './addresses';

export function SessionBlock({ project, session, hasScene }: { project: Project; session: GuardQuery<Session>; hasScene: boolean }) {
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const end = useGuardAction((g) => g.session.end(project.id));
  const revoke = useGuardAction((g, id: string) => g.session.revokeStandingApproval(id));

  const confirmEnd = async () => {
    const next = await end.run();
    setConfirming(false);
    if (next) toast.show('The session ended. Its Standing Approvals were dropped.', 'ok');
  };

  return (
    <QueryBoundary query={session} label="Loading the session" skeleton={<Skeleton lines={2} />}>
      {(s) => (
        <>
          {hasScene && (
            <div className="max-session" data-testid="max-session">
              <h3 className="side-panel__subhead">
                Session
                {s.state === 'interrupted' && (
                  <Tag tone="warning" className="tag-compact">
                    Interrupted
                  </Tag>
                )}
              </h3>
              <dl className="max-session__facts">
                <div className="max-session__fact">
                  <dt>Started</dt>
                  <dd>
                    <When iso={s.startedAt} />
                  </dd>
                </div>
                <div className="max-session__fact">
                  <dt>Recovery Point taken at the start</dt>
                  <dd>
                    {s.recoveryPoint ? (
                      <Link
                        className="text-link max-session__file"
                        to={recoveryPointAddress(project.id, s.recoveryPointId)}
                        title={s.recoveryPoint.fileName}
                      >
                        {s.recoveryPoint.fileName}
                      </Link>
                    ) : (
                      <span className="max-panel__muted">None in this session. The next session takes one.</span>
                    )}
                  </dd>
                </div>
              </dl>
              <div className="max-session__actions">
                <Button size="sm" variant="ghost" onClick={() => setConfirming(true)}>
                  End session
                </Button>
              </div>
              {end.error && <p className="tone-danger max-panel__small">{end.error.message}</p>}
              <ConfirmDialog
                open={confirming}
                title="End the session?"
                body={
                  <>
                    <p>
                      {s.standingApprovals.length === 0
                        ? 'This session has no Standing Approvals.'
                        : `${plural(s.standingApprovals.length, 'Standing Approval')} ${s.standingApprovals.length === 1 ? 'is' : 'are'} dropped.`}{' '}
                      The scene stays attached. Changes waiting for your decision stay.
                    </p>
                  </>
                }
                confirmLabel="End session"
                pending={end.pending}
                onConfirm={confirmEnd}
                onCancel={() => setConfirming(false)}
              />
            </div>
          )}

          <div className="max-panel__standing">
            <h3 className="side-panel__subhead">Standing Approvals</h3>
            {s.standingApprovals.length === 0 ? (
              <p className="max-panel__muted">None this session.</p>
            ) : (
              <ul className="standing-list" aria-label="Standing Approvals">
                {s.standingApprovals.map((a) => (
                  <li key={a.id} className="standing-list__item">
                    <div className="standing-list__text">
                      <span className="standing-list__kind">{changeKindLabels[a.kind]}</span>
                      <span className="standing-list__group">
                        {a.group.name} · {a.group.objectIds.length} {a.group.objectIds.length === 1 ? 'object' : 'objects'}
                      </span>
                      <span className="max-panel__muted">until this session ends</span>
                    </div>
                    <Button size="sm" variant="ghost" onClick={() => revoke.run(a.id)} pending={revoke.pending}>
                      Revoke
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </QueryBoundary>
  );
}
