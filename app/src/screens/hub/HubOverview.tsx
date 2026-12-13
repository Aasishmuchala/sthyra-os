// The top of the Hub: four figures and what needs a person's attention. Everything is derived from the three
// lists the screen already holds; signed-out Connectors also read their detail to know whether a key is stored.

import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ArrowDown } from 'lucide-react';
import type { Connector, Extension, MaxPlugin } from '../../guard/types';
import { useGuardQuery } from '../../guard/react';
import { Button, Money, SectionLabel, Skeleton, StatusDot } from '../../components';
import { lastRun } from './HubCards';
import {
  NOTHING_NEEDS_YOU,
  keyMissingSentence,
  lastRunFailedSentence,
  maxPluginNeedSentence,
  signedOutSentence,
  waitingAnswerSentence,
} from './hubText';

export type HubSectionId = 'extensions' | 'connectors' | 'max-software';

interface StatProps {
  label: string;
  value: number | ReactNode;
  line: string;
  onGo?: () => void;
}

function Stat({ label, value, line, onGo }: StatProps) {
  const body = (
    <>
      <span className="hub-stat__label label">{label}</span>
      <span className="hub-stat__value">{value}</span>
      <span className="hub-stat__line">{line}</span>
    </>
  );
  if (!onGo) {
    return (
      <div className="hub-stat hub-stat--still" data-stat={label}>
        {body}
      </div>
    );
  }
  return (
    <button type="button" className="hub-stat" data-stat={label} aria-label={`${label}: ${String(value)} ${line}`} onClick={onGo}>
      {body}
      <ArrowDown className="hub-stat__go" size={14} strokeWidth={1.75} aria-hidden />
    </button>
  );
}

/** A signed-out Connector: whether its key is stored decides the sentence and the action. */
function SignedOutRow({ connector, onSignIn }: { connector: Connector; onSignIn: () => void }) {
  const detail = useGuardQuery((g) => g.hub.connector(connector.id), [connector.id], ['hub', 'settings']);
  if (detail.state === 'loading' && !detail.data) {
    return (
      <li className="hub-attention__row" aria-busy="true">
        <Skeleton lines={1} className="hub-attention__skeleton" />
      </li>
    );
  }
  if (!detail.data) return null;
  if (detail.data.keyId && !detail.data.keyPresent) {
    return (
      <Row text={keyMissingSentence(connector.name)} id={connector.id}>
        <Link className="text-link" to={`/settings?key=${encodeURIComponent(detail.data.keyId)}`}>
          Store the key
        </Link>
      </Row>
    );
  }
  return (
    <Row text={signedOutSentence(connector.name)} id={connector.id}>
      <Button variant="secondary" size="sm" onClick={onSignIn}>
        Sign in
      </Button>
    </Row>
  );
}

function Row({ id, text, children }: { id: string; text: string; children?: ReactNode }) {
  return (
    <li className="hub-attention__row" data-needs={id}>
      <StatusDot tone="warning" label={text} className="hub-attention__text" />
      {children && <span className="hub-attention__action">{children}</span>}
    </li>
  );
}

export interface HubOverviewProps {
  maxPlugins: MaxPlugin[];
  extensions: Extension[];
  connectors: Connector[];
  onGo: (section: HubSectionId) => void;
  onOpenExtension: (id: string) => void;
  onOpenConnector: (id: string) => void;
  onSignIn: (id: string) => void;
}

export function HubOverview({ maxPlugins, extensions, connectors, onGo, onOpenExtension, onOpenConnector, onSignIn }: HubOverviewProps) {
  const on = extensions.filter((e) => e.enabled).length;
  const ready = connectors.filter((c) => c.state === 'ready' || c.state === 'signed-in').length;
  const detected = maxPlugins.filter((p) => p.detected).length;
  const spend = connectors.reduce((sum, c) => sum + c.spendCents, 0);

  const short = maxPlugins.filter((p) => p.detected && !p.satisfied && p.neededBy.length > 0);
  const failed = extensions.filter((e) => lastRun(e)?.outcome === 'failed');
  const signedOut = connectors.filter((c) => c.state === 'signed-out' && c.canSignIn);
  const waiting = connectors.filter((c) => c.state === 'waiting-written-answer');
  const count = short.length + failed.length + signedOut.length + waiting.length;

  return (
    <section className="hub-overview" aria-label="Overview">
      <div className="hub-stats">
        <Stat label="Extensions" value={on} line={`of ${extensions.length} on`} onGo={() => onGo('extensions')} />
        <Stat label="Connectors" value={ready} line={`of ${connectors.length} ready`} onGo={() => onGo('connectors')} />
        <Stat label="Max Plugins" value={detected} line={`of ${maxPlugins.length} detected`} onGo={() => onGo('max-software')} />
        <Stat label="Spend this month" value={<Money cents={spend} />} line="through Connectors" />
      </div>

      <div className="hub-attention">
        <SectionLabel as="div" id="hub-attention" aside={count > 0 ? <span className="num">{count}</span> : undefined}>
          Needs you
        </SectionLabel>
        {count === 0 ? (
          <p className="hub-attention__none">
            <StatusDot tone="ok" label={NOTHING_NEEDS_YOU} />
          </p>
        ) : (
          <ul className="hub-attention__list" aria-labelledby="hub-attention">
            {short.map((p) => (
              <Row key={p.id} id={p.id} text={maxPluginNeedSentence(p.note, p.name, p.version)} />
            ))}
            {failed.map((e) => (
              <Row key={e.id} id={e.id} text={lastRunFailedSentence(e.name)}>
                <Button variant="secondary" size="sm" onClick={() => onOpenExtension(e.id)}>
                  Open {e.name}
                </Button>
              </Row>
            ))}
            {signedOut.map((c) => (
              <SignedOutRow key={c.id} connector={c} onSignIn={() => onSignIn(c.id)} />
            ))}
            {waiting.map((c) => (
              <Row key={c.id} id={c.id} text={waitingAnswerSentence(c.name)}>
                <Button variant="secondary" size="sm" onClick={() => onOpenConnector(c.id)}>
                  Open {c.name}
                </Button>
              </Row>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
