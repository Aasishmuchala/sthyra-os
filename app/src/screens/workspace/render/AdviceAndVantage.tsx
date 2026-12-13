// Settings advice from the Rendering Role (it arrives as a Change, approved in Chat) and Vantage for live review.

import { useState } from 'react';
import { Link } from 'react-router';
import { MonitorPlay } from 'lucide-react';
import type { Project, RequestOutcome } from '../../../guard/types';
import { useGuardAction, useGuardQuery } from '../../../guard/react';
import { Button, EmptyState, KeyValue, Notice, QueryBoundary, SectionLabel, Skeleton, StatusDot, useMaxBlocked } from '../../../components';
import { ADVICE_ASK, ADVICE_LINE, VANTAGE_OPEN, chatChangeHref } from './renderText';

export function SettingsAdvice({ project }: { project: Project }) {
  const blocked = useMaxBlocked(project);
  const advise = useGuardAction((g) => g.render.adviseSettings(project.id));
  const [outcome, setOutcome] = useState<RequestOutcome | null>(null);

  const ask = async () => {
    const out = await advise.run();
    if (out) setOutcome(out);
  };

  const changeId = outcome && (outcome.status === 'awaiting-decision' || outcome.status === 'applied-under-standing-approval') ? outcome.changeId : null;

  return (
    <section className="render-side" aria-label="Settings advice" data-testid="settings-advice">
      <SectionLabel>Settings advice</SectionLabel>
      <p className="render-side__line">{ADVICE_LINE}</p>
      {blocked === undefined ? (
        <div aria-busy="true">
          <span className="sr-only">Loading whether 3ds Max is free</span>
          <Skeleton lines={1} />
        </div>
      ) : (
        <div>
          <Button variant="secondary" onClick={ask} pending={advise.pending} disabledReason={blocked}>
            {ADVICE_ASK}
          </Button>
        </div>
      )}
      {changeId && (
        <Notice
          tone="info"
          title="The advice is waiting for your approval"
          actions={
            <Link className="render-link" to={chatChangeHref(project.id, changeId)}>
              Open the approval in Chat
            </Link>
          }
        >
          The Rendering Role proposed new render settings as {changeId}. Nothing changes until you approve it.
        </Notice>
      )}
      {outcome?.status === 'refused' && (
        <Notice tone="warning" title="Refused by the Guard">
          {outcome.refusal.reason}
        </Notice>
      )}
      {advise.error && <Notice tone="danger">{advise.error.message}</Notice>}
    </section>
  );
}

export function VantagePanel({ project }: { project: Project }) {
  const vantage = useGuardQuery((g) => g.render.vantage(project.id), [project.id], ['render']);
  const blocked = useMaxBlocked(project);
  const open = useGuardAction((g) => g.render.openVantage(project.id));

  return (
    <section className="render-side" aria-label="Vantage" data-testid="vantage">
      <SectionLabel>Vantage</SectionLabel>
      <QueryBoundary query={vantage} label="Loading Vantage" skeleton={<Skeleton lines={3} />}>
        {(v) =>
          !v.installed ? (
            <EmptyState
              size="sm"
              icon={MonitorPlay}
              title="Vantage is not on this workstation"
              text="Once Chaos Vantage is installed, live review of the Attached Scene opens from here."
            />
          ) : (
            <>
              <KeyValue
                rows={[
                  { label: 'Installed', value: v.version ? `Yes, version ${v.version}` : 'Yes' },
                  {
                    label: 'Live link',
                    value: <StatusDot tone={v.liveLink === 'started' ? 'ok' : 'neutral'} label={v.liveLink === 'started' ? 'Started' : 'Not started'} />,
                  },
                ]}
              />
              <div>
                <Button
                  variant="secondary"
                  icon={MonitorPlay}
                  onClick={() => void open.run()}
                  pending={open.pending}
                  disabled={blocked === undefined}
                  disabledReason={v.liveLink === 'started' ? 'The live link is started.' : (blocked ?? null)}
                >
                  {VANTAGE_OPEN}
                </Button>
              </div>
              <p className="render-side__note" data-testid="vantage-note">
                {v.note}
              </p>
              {open.error && <Notice tone="danger">{open.error.message}</Notice>}
            </>
          )
        }
      </QueryBoundary>
    </section>
  );
}
