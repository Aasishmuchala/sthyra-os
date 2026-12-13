// The Hub's three kinds, each in its own shape. Extensions and Connectors are raised cards that open their
// sheet: the name is a real button whose hit area stretches over the card, and the card's own control (the On
// switch, Sign in or out) sits above it so using it never opens the sheet. Max Plugins are quiet tiles with no
// control of any kind: Sthyra OS only detects them.

import { Link } from 'react-router';
import { Cloud, Monitor, ShieldCheck, ShieldOff } from 'lucide-react';
import type { Connector, Extension, MaxPlugin } from '../../guard/types';
import { useGuardQuery } from '../../guard/react';
import { Button, Card, LevelTag, Money, SourceClassTag, StatusDot, Switch, Tag, When } from '../../components';
import { CONNECTOR_TEXT, CONNECTOR_TONE, KEY_NOT_STORED, NDA_NO, NDA_YES, STAYS_HERE, usesServices } from './hubText';

const SHOWN_COMMANDS = 3;

export function lastRun(extension: Extension) {
  return [...extension.recentRuns].sort((a, b) => b.at.localeCompare(a.at))[0] ?? null;
}

/** Two letters for an Extension's tile: the first letter and the next capital, else the first two letters. */
export function monogram(name: string): string {
  const letters = name.replace(/[^A-Za-z0-9]/g, '');
  const next = letters.slice(1).match(/[A-Z]/)?.[0];
  return (letters[0] + (next ?? letters[1] ?? '')).toUpperCase();
}

/** A command in plain words: its description without the trailing full stop. */
export function commandText(description: string): string {
  return description.trim().replace(/\.$/, '');
}

function OpenButton({ name, selected, onOpen, as: Heading = 'h3' }: { name: string; selected: boolean; onOpen: () => void; as?: 'h3' | 'h4' }) {
  return (
    <Heading className="hub-card__name">
      <button type="button" className="hub-card__open" aria-current={selected ? 'true' : undefined} onClick={onOpen}>
        {name}
      </button>
    </Heading>
  );
}

export interface ExtensionCardProps {
  extension: Extension;
  selected: boolean;
  pending: boolean;
  onOpen: () => void;
  onToggle: (checked: boolean) => void;
}

export function ExtensionCard({ extension: e, selected, pending, onOpen, onToggle }: ExtensionCardProps) {
  const run = lastRun(e);
  const shown = e.commands.slice(0, SHOWN_COMMANDS);
  const more = e.commands.length - shown.length;
  return (
    <Card
      interactive
      padding="none"
      className={['hub-card', 'hub-ext', e.enabled ? '' : 'is-off', selected ? 'is-selected' : ''].filter(Boolean).join(' ')}
      data-extension={e.id}
    >
      <div className="hub-card__head">
        <span className="hub-monogram" aria-hidden>
          {monogram(e.name)}
        </span>
        <div className="hub-card__titles">
          <OpenButton name={e.name} selected={selected} onOpen={onOpen} />
          <span className="hub-card__version num">{e.version}</span>
        </div>
        <Switch className="hub-card__raise" label={`${e.name} on`} hideLabel checked={e.enabled} pending={pending} onChange={onToggle} />
      </div>
      <p className="hub-card__summary">{e.summary}</p>
      <ul className="hub-ext__commands" aria-label={`${e.name} commands`}>
        {shown.map((c) => (
          <li key={c.id}>
            <LevelTag level={c.level} />
            <span className="hub-ext__command" title={c.name}>
              {commandText(c.description)}
            </span>
          </li>
        ))}
        {more > 0 && <li className="hub-ext__more tone-muted">+{more} more</li>}
      </ul>
      <div className="hub-card__foot">
        <span className="hub-card__run">
          {run ? (
            <>
              <StatusDot tone={run.outcome === 'succeeded' ? 'ok' : 'danger'} label={run.outcome === 'succeeded' ? 'Succeeded' : 'Failed'} />
              <When iso={run.at} className="tone-muted" />
            </>
          ) : (
            <span className="tone-muted">Not run yet</span>
          )}
        </span>
        {e.outsideServices.length === 0 ? (
          <Tag icon={Monitor}>{STAYS_HERE}</Tag>
        ) : (
          <Tag icon={Cloud} className="hub-card__raise" title={e.dataLeaving}>
            {usesServices(e.outsideServices)}
          </Tag>
        )}
      </div>
    </Card>
  );
}

/** A signed-out Connector's action: Sign in when its key is stored, otherwise the way to store the key. */
function SignInAction({ connector, onSignIn }: { connector: Connector; onSignIn: () => void }) {
  const detail = useGuardQuery((g) => g.hub.connector(connector.id), [connector.id], ['hub', 'settings']);
  if (!detail.data) return null;
  if (detail.data.keyId && !detail.data.keyPresent) {
    return (
      <span className="hub-signin hub-card__raise">
        <span className="tone-muted">{KEY_NOT_STORED}</span>
        <Link className="text-link" to={`/settings?key=${encodeURIComponent(detail.data.keyId)}`}>
          Store the key
        </Link>
      </span>
    );
  }
  return (
    <Button className="hub-card__raise" variant="secondary" size="sm" onClick={onSignIn}>
      Sign in
    </Button>
  );
}

export interface ConnectorCardProps {
  connector: Connector;
  selected: boolean;
  onOpen: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
}

export function ConnectorCard({ connector: c, selected, onOpen, onSignIn, onSignOut }: ConnectorCardProps) {
  let action = null;
  if (c.canSignIn && c.state === 'signed-in') {
    action = (
      <Button className="hub-card__raise" variant="secondary" size="sm" onClick={onSignOut}>
        Sign out
      </Button>
    );
  } else if (c.canSignIn && c.state === 'signed-out') {
    action = <SignInAction connector={c} onSignIn={onSignIn} />;
  }
  return (
    <Card
      interactive
      padding="none"
      className={['hub-card', 'hub-conn', selected ? 'is-selected' : ''].filter(Boolean).join(' ')}
      data-connector={c.id}
    >
      <div className="hub-card__head">
        <div className="hub-card__titles">
          <OpenButton as="h4" name={c.name} selected={selected} onOpen={onOpen} />
        </div>
        {c.sourceClass && <SourceClassTag sourceClass={c.sourceClass} />}
      </div>
      <div className="hub-conn__status">
        <StatusDot tone={CONNECTOR_TONE[c.state]} label={c.stateText || CONNECTOR_TEXT[c.state]} />
        <span className={['hub-conn__nda', c.availableOnNda ? '' : 'tone-muted'].filter(Boolean).join(' ')}>
          {c.availableOnNda ? <ShieldCheck size={13} strokeWidth={1.75} aria-hidden /> : <ShieldOff size={13} strokeWidth={1.75} aria-hidden />}
          {c.availableOnNda ? NDA_YES : NDA_NO}
        </span>
      </div>
      <div className="hub-conn__sends">
        <span className="label">Sends out</span>
        <p>{c.dataSentOut}</p>
      </div>
      {(c.spendCents > 0 || action) && (
        <div className="hub-card__foot">
          {c.spendCents > 0 ? (
            <span className="hub-conn__spend">
              <Money cents={c.spendCents} /> <span className="tone-muted">this month</span>
            </span>
          ) : (
            <span />
          )}
          {action}
        </div>
      )}
    </Card>
  );
}

export function MaxPluginTile({ item: p }: { item: MaxPlugin }) {
  let status;
  if (!p.detected) status = <StatusDot tone="neutral" label="Not detected" />;
  else if (p.satisfied) status = <StatusDot tone="ok" label="Meets what Extensions need" />;
  else status = <StatusDot tone="warning" label={p.note ?? 'Does not meet what Extensions need'} />;
  return (
    <li className="hub-tile" data-max-software={p.id}>
      <div className="hub-tile__head">
        <span className="hub-tile__name">{p.name}</span>
        {p.version && p.detected ? <span className="hub-tile__version num">{p.version}</span> : <span className="hub-tile__version tone-muted">Not detected</span>}
      </div>
      <span className="hub-tile__vendor">{p.vendor}</span>
      <div className="hub-tile__status">{status}</div>
      {p.neededBy.length > 0 && <p className="hub-tile__needed">Needed by {p.neededBy.join(', ')}</p>}
    </li>
  );
}
