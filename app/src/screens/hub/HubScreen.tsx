// The Hub: Max Plugins (detected only), Extensions (the studio's packages) and Connectors (signed-in links).
// The three are never merged into one list.

import { useState } from 'react';
import type { Connector, Extension, MaxPlugin } from '../../guard/types';
import { useGuardAction, useGuardQuery } from '../../guard/react';
import {
  Button,
  DataTable,
  LevelTag,
  Money,
  Notice,
  Screen,
  SectionLabel,
  SourceClassTag,
  StatusDot,
  Switch,
  Tag,
  When,
  type DataTableColumn,
} from '../../components';
import './HubScreen.css';

function lastRun(extension: Extension) {
  return [...extension.recentRuns].sort((a, b) => b.at.localeCompare(a.at))[0] ?? null;
}

const maxPluginColumns: DataTableColumn<MaxPlugin>[] = [
  { key: 'name', header: 'Name', render: (p) => p.name },
  { key: 'vendor', header: 'Vendor', render: (p) => p.vendor },
  {
    key: 'version',
    header: 'Version',
    render: (p) => (p.version && p.detected ? <span className="num">{p.version}</span> : <span className="tone-muted">Not detected</span>),
  },
  { key: 'needed', header: 'Needed by', render: (p) => (p.neededBy.length > 0 ? p.neededBy.join(', ') : <span className="tone-muted">–</span>) },
  {
    key: 'status',
    header: 'Status',
    render: (p) => {
      if (!p.detected) return <StatusDot tone="neutral" label="Not detected" />;
      if (p.satisfied) return <StatusDot tone="ok" label="Meets what Extensions need" />;
      return <StatusDot tone="warning" label={p.note ?? 'Does not meet what Extensions need'} />;
    },
  },
];

function ExtensionDetail({ extension }: { extension: Extension }) {
  return (
    <div className="hub-detail">
      <div className="hub-detail__block">
        <h3 className="label">Commands</h3>
        <ul className="hub-commands">
          {extension.commands.map((command) => (
            <li key={command.id} className="hub-commands__item">
              <span className="hub-commands__name">{command.name}</span>
              <LevelTag level={command.level} />
              <span className="tone-muted">{command.description}</span>
              {command.paid && <Tag tone="warning">Paid step</Tag>}
            </li>
          ))}
        </ul>
      </div>
      <div className="hub-detail__pair">
        <div className="hub-detail__block">
          <h3 className="label">Needs</h3>
          <p className="hub-detail__text">{extension.needs.length > 0 ? extension.needs.join(', ') : 'Nothing'}</p>
        </div>
        <div className="hub-detail__block">
          <h3 className="label">Sends out</h3>
          <p className="hub-detail__text">{extension.dataLeaving}</p>
        </div>
      </div>
      <div className="hub-detail__block">
        <h3 className="label">Recent runs</h3>
        <table className="hub-runs">
          <caption className="sr-only">{`Recent runs of ${extension.name}`}</caption>
          <thead>
            <tr>
              <th scope="col">When</th>
              <th scope="col">Command</th>
              <th scope="col">Project</th>
              <th scope="col">Outcome</th>
              <th scope="col">Duration</th>
              <th scope="col">Message</th>
            </tr>
          </thead>
          <tbody>
            {extension.recentRuns.map((run) => (
              <tr key={run.id}>
                <td>
                  <When iso={run.at} />
                </td>
                <td>{run.commandName}</td>
                <td>{run.projectName}</td>
                <td>
                  <StatusDot tone={run.outcome === 'succeeded' ? 'ok' : 'danger'} label={run.outcome === 'succeeded' ? 'Succeeded' : 'Failed'} />
                </td>
                <td className="num">{run.durationSec} s</td>
                <td className="tone-muted">{run.message ?? '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const CONNECTOR_TONE = {
  ready: 'ok',
  'signed-in': 'ok',
  'signed-out': 'neutral',
  'waiting-written-answer': 'warning',
  'not-connected': 'neutral',
} as const;

const CONNECTOR_TEXT = {
  ready: 'Ready',
  'signed-in': 'Signed in',
  'signed-out': 'Signed out',
  'waiting-written-answer': 'Waiting for a written answer',
  'not-connected': 'Not connected',
} as const;

export function HubScreen() {
  const maxPlugins = useGuardQuery((g) => g.hub.maxPlugins(), [], ['hub']);
  const extensions = useGuardQuery((g) => g.hub.extensions(), [], ['hub']);
  const connectors = useGuardQuery((g) => g.hub.connectors(), [], ['hub']);
  const setEnabled = useGuardAction((g, id: string, enabled: boolean) => g.hub.setExtensionEnabled(id, enabled));
  const signIn = useGuardAction((g, id: string) => g.hub.signIn(id));
  const signOut = useGuardAction((g, id: string) => g.hub.signOut(id));
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  const queries = [maxPlugins, extensions, connectors];
  const state = queries.some((q) => q.state === 'error') ? 'error' : queries.some((q) => q.state === 'loading') ? 'loading' : 'ready';

  const extensionColumns: DataTableColumn<Extension>[] = [
    {
      key: 'name',
      header: 'Name',
      render: (e) => (
        <div className="hub-name">
          <span>{e.name}</span>
          <span className="hub-name__summary">{e.summary}</span>
        </div>
      ),
    },
    { key: 'version', header: 'Version', render: (e) => <span className="num">{e.version}</span> },
    { key: 'commands', header: 'Commands', align: 'right', render: (e) => <span className="num">{e.commands.length}</span> },
    {
      key: 'last',
      header: 'Last run',
      render: (e) => {
        const run = lastRun(e);
        if (!run) return <span className="tone-muted">–</span>;
        return (
          <span className="hub-lastrun">
            <When iso={run.at} />
            <StatusDot tone={run.outcome === 'succeeded' ? 'ok' : 'danger'} label={run.outcome === 'succeeded' ? 'Succeeded' : 'Failed'} />
          </span>
        );
      },
    },
    {
      key: 'on',
      header: 'On',
      align: 'right',
      render: (e) => <Switch label={`${e.name} on`} hideLabel checked={e.enabled} onChange={(checked) => void setEnabled.run(e.id, checked)} />,
    },
  ];

  const connectorColumns: DataTableColumn<Connector>[] = [
    { key: 'name', header: 'Name', render: (c) => c.name },
    { key: 'class', header: 'Class', render: (c) => (c.sourceClass ? <SourceClassTag sourceClass={c.sourceClass} /> : <span className="tone-muted">–</span>) },
    { key: 'state', header: 'State', render: (c) => <StatusDot tone={CONNECTOR_TONE[c.state]} label={c.stateText || CONNECTOR_TEXT[c.state]} /> },
    { key: 'sends', header: 'Sends out', render: (c) => c.dataSentOut },
    { key: 'nda', header: 'NDA Projects', render: (c) => (c.availableOnNda ? 'Available' : <span className="tone-muted">Unavailable</span>) },
    { key: 'spend', header: 'Spend this month', align: 'right', render: (c) => <Money cents={c.spendCents} /> },
    {
      key: 'action',
      header: <span className="sr-only">Sign in or out</span>,
      align: 'right',
      render: (c) => {
        if (!c.canSignIn) return null;
        if (c.state === 'signed-in') {
          return (
            <Button variant="secondary" size="sm" onClick={() => void signOut.run(c.id)}>
              Sign out
            </Button>
          );
        }
        if (c.state === 'signed-out') {
          return (
            <Button variant="secondary" size="sm" onClick={() => void signIn.run(c.id)}>
              Sign in
            </Button>
          );
        }
        return null;
      },
    },
  ];

  return (
    <Screen
      id="hub"
      state={state}
      title="Hub"
      description="Max Plugins are detected. Extensions and Connectors are managed here."
      error={queries.find((q) => q.error)?.error}
    >
      <div className="hub">
        <section className="hub__section" aria-labelledby="hub-max-software">
          <SectionLabel id="hub-max-software" aside={<Tag>Read-only</Tag>}>
            Max Plugins
          </SectionLabel>
          <p className="hub__sentence">Vendor software inside 3ds Max. Sthyra OS detects it and checks its version. It never installs, updates or licenses it.</p>
          <DataTable caption="Max Plugins" columns={maxPluginColumns} rows={maxPlugins.data ?? []} rowKey={(p) => p.id} />
        </section>

        <section className="hub__section" aria-labelledby="hub-extensions">
          <SectionLabel id="hub-extensions">Extensions</SectionLabel>
          <p className="hub__sentence">Packages built on the Sthyra SDK. Each command declares its level.</p>
          <DataTable
            caption="Extensions"
            columns={extensionColumns}
            rows={extensions.data ?? []}
            rowKey={(e) => e.id}
            rowMuted={(e) => !e.enabled}
            onRowClick={(e) => setExpandedKey((key) => (key === e.id ? null : e.id))}
            expandedKey={expandedKey}
            renderExpanded={(e) => <ExtensionDetail extension={e} />}
          />
        </section>

        <section className="hub__section" aria-labelledby="hub-connectors">
          <SectionLabel id="hub-connectors">Connectors</SectionLabel>
          <p className="hub__sentence">Signed-in links to outside services. Keys never leave the Guard.</p>
          <DataTable caption="Connectors" columns={connectorColumns} rows={connectors.data ?? []} rowKey={(c) => c.id} />
          <Notice tone="info">On an NDA Project, Connectors that send pictures are refused by the Guard.</Notice>
        </section>
      </div>
    </Screen>
  );
}
