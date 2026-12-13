// One Connector: its class and state, what it sends out, NDA, whether its key is present (with a way to Settings),
// this month's spend by Project, and sign in and out. Poliigon and Chaos Cosmos say why they wait.

import { Link } from 'react-router';
import type { ConnectorDetail } from '../../guard/types';
import { useGuardAction, useGuardQuery } from '../../guard/react';
import { Button, Money, Notice, QueryBoundary, SectionLabel, Sheet, SourceClassTag, StatusDot, Tag, When, useUnknownId } from '../../components';
import { SheetSkeleton } from './ExtensionSheet';
import { CONNECTOR_TEXT, CONNECTOR_TONE, EMAIL_DRAFTED, KEY_NOT_STORED, UNKNOWN_CONNECTOR, WRITTEN_ANSWER_SENTENCE } from './hubText';

interface ConnectorSheetProps {
  connectorId: string;
  onClose: () => void;
}

export function ConnectorSheet({ connectorId, onClose }: ConnectorSheetProps) {
  const query = useGuardQuery((g) => g.hub.connector(connectorId), [connectorId], ['hub', 'settings', 'projects']);
  const connector = query.data && query.data.id === connectorId ? query.data : undefined;
  const unknown = useUnknownId(connectorId, query, UNKNOWN_CONNECTOR, onClose);
  if (unknown) return null;

  return (
    <Sheet
      open
      onClose={onClose}
      title={connector?.name ?? 'Connector'}
      label="Connector"
      side="right"
      width={560}
      dataSheet="connector"
    >
      <QueryBoundary query={{ ...query, data: connector }} label="Loading the Connector" skeleton={<SheetSkeleton />}>
        {(detail) => <ConnectorBody connector={detail} />}
      </QueryBoundary>
    </Sheet>
  );
}

function ConnectorBody({ connector }: { connector: ConnectorDetail }) {
  const signIn = useGuardAction((g, id: string) => g.hub.signIn(id));
  const signOut = useGuardAction((g, id: string) => g.hub.signOut(id));
  const error = signIn.error ?? signOut.error;
  const total = connector.spendLines.reduce((sum, l) => sum + l.cents, 0);

  let signControl = null;
  if (connector.canSignIn && connector.state === 'signed-in') {
    signControl = (
      <Button variant="secondary" size="sm" pending={signOut.pending} onClick={() => void signOut.run(connector.id)}>
        Sign out
      </Button>
    );
  } else if (connector.canSignIn && connector.state === 'signed-out' && connector.keyId && !connector.keyPresent) {
    // Signing in needs the stored key: the way on is to store it, not a Sign in that can only be refused.
    signControl = (
      <span className="hub-signin">
        <span className="tone-muted">{KEY_NOT_STORED}</span>
        <Link className="text-link" to={`/settings?key=${encodeURIComponent(connector.keyId)}`}>
          Store the key
        </Link>
      </span>
    );
  } else if (connector.canSignIn && connector.state === 'signed-out') {
    signControl = (
      <Button variant="secondary" size="sm" pending={signIn.pending} onClick={() => void signIn.run(connector.id)}>
        Sign in
      </Button>
    );
  }

  return (
    <div className="hub-sheet">
      <div className="hub-sheet__lead hub-sheet__lead--row">
        <StatusDot tone={CONNECTOR_TONE[connector.state]} label={connector.stateText || CONNECTOR_TEXT[connector.state]} />
        {connector.sourceClass && <SourceClassTag sourceClass={connector.sourceClass} />}
        <span className="hub-sheet__spacer" />
        {signControl}
      </div>
      {error && (
        <p className="tone-danger hub-sheet__error" role="alert">
          {error.message}
        </p>
      )}

      {connector.writtenAnswer && (
        <Notice tone="warning" title={WRITTEN_ANSWER_SENTENCE}>
          <p>{EMAIL_DRAFTED}</p>
          <p className="hub-sheet__muted">What it asks: {connector.writtenAnswer.asked}</p>
        </Notice>
      )}

      <section className="hub-sheet__section" aria-label="What it sends out">
        <SectionLabel as="h3">What it sends out</SectionLabel>
        <dl className="hub-facts">
          <div className="hub-facts__row">
            <dt>Sends out</dt>
            <dd>{connector.dataSentOut}</dd>
          </div>
          <div className="hub-facts__row">
            <dt>Pictures</dt>
            <dd>{connector.sendsPictures ? 'Sends pictures, on Cloud Allowed Projects only' : 'Sends no pictures'}</dd>
          </div>
          <div className="hub-facts__row">
            <dt>NDA Projects</dt>
            <dd>{connector.availableOnNda ? 'Available' : 'Unavailable. The Guard refuses it on an NDA Project.'}</dd>
          </div>
        </dl>
      </section>

      <section className="hub-sheet__section" aria-label="Key">
        <SectionLabel as="h3">Key</SectionLabel>
        {connector.keyId ? (
          <div className="hub-key">
            {connector.keyPresent ? <Tag tone="ok">Stored</Tag> : <Tag tone="warning">Not stored</Tag>}
            <span className="hub-key__text">
              {connector.keyPresent ? 'Kept in the Windows credential store. Only the Guard reads it.' : 'No key is stored, so it cannot be used.'}
            </span>
            <Link className="text-link" to={`/settings?key=${encodeURIComponent(connector.keyId)}`}>
              {connector.keyPresent ? 'Replace it in Settings' : 'Store a key in Settings'}
            </Link>
          </div>
        ) : (
          <p className="hub-sheet__muted">Needs no key.</p>
        )}
        {connector.lastUsedAt && (
          <p className="hub-sheet__muted">
            Last used <When iso={connector.lastUsedAt} />
          </p>
        )}
      </section>

      <section className="hub-sheet__section" aria-label="Spend this month">
        <SectionLabel as="h3" aside={<Money cents={connector.spendCents} />}>
          Spend this month
        </SectionLabel>
        {connector.spendLines.length === 0 ? (
          <p className="hub-sheet__muted">Nothing spent through it this month. Each Project's spend appears here once a Quote runs.</p>
        ) : (
          <dl className="hub-facts">
            {connector.spendLines.map((line) => (
              <div key={line.label} className="hub-facts__row">
                <dt>{line.label}</dt>
                <dd className="hub-facts__money">
                  <Money cents={line.cents} />
                </dd>
              </div>
            ))}
            <div className="hub-facts__row hub-facts__row--total">
              <dt>Total</dt>
              <dd className="hub-facts__money">
                <Money cents={total} />
              </dd>
            </div>
          </dl>
        )}
      </section>
    </div>
  );
}
