// The Hub: an overview, then Extensions (the studio's packages), Connectors (signed-in links) and Max Plugins
// (detected only). The three are never merged into one list. What you operate is a raised card; what is only
// detected is a quiet tile. An Extension, a Connector and the SDK document open in sheets addressed by
// `?extension=`, `?connector=` and `?sdk=1`; the sheets sit beside the screen, so each has its own loading and
// error states.

import { useRef } from 'react';
import { BookOpen } from 'lucide-react';
import type { Connector } from '../../guard/types';
import { useGuardAction, useGuardQuery } from '../../guard/react';
import { Button, EmptyState, Notice, Screen, SectionLabel, Tag, useSheetParams } from '../../components';
import { ConnectorSheet } from './ConnectorSheet';
import { ExtensionSheet } from './ExtensionSheet';
import { useExtensionSwitch } from './ExtensionSwitch';
import { SdkSheet } from './SdkSheet';
import { ConnectorCard, ExtensionCard, MaxPluginTile } from './HubCards';
import { HubOverview, type HubSectionId } from './HubOverview';
import { HUB_DESCRIPTION, MAX_NOT_RUNNING } from './hubText';
import './HubScreen.css';
import './HubSheets.css';

export function HubScreen() {
  const maxPlugins = useGuardQuery((g) => g.hub.maxPlugins(), [], ['hub']);
  const extensions = useGuardQuery((g) => g.hub.extensions(), [], ['hub']);
  const connectors = useGuardQuery((g) => g.hub.connectors(), [], ['hub']);
  // Whether 3ds Max runs at all: with no window, the Max Plugins are what was detected last time.
  const instances = useGuardQuery((g) => g.max.instances(), [], ['max']);
  const signIn = useGuardAction((g, id: string) => g.hub.signIn(id));
  const signOut = useGuardAction((g, id: string) => g.hub.signOut(id));
  const switcher = useExtensionSwitch();
  const { params, set } = useSheetParams();
  const sections = useRef<Partial<Record<HubSectionId, HTMLElement | null>>>({});

  const extensionId = params.get('extension');
  const connectorId = params.get('connector');
  const sdk = params.get('sdk') === '1';

  const queries = [maxPlugins, extensions, connectors];
  const state = queries.some((q) => q.state === 'error') ? 'error' : queries.some((q) => q.state === 'loading') ? 'loading' : 'ready';

  const maxNotRunning = instances.state === 'ready' && (instances.data ?? []).length === 0;
  const openExtension = (id: string) => set({ extension: id, connector: null, sdk: null });
  const openConnector = (id: string) => set({ connector: id, extension: null, sdk: null });
  const go = (id: HubSectionId) => sections.current[id]?.scrollIntoView?.({ block: 'start' });

  const allConnectors = connectors.data ?? [];
  const groups: { id: string; label: string; items: Connector[] }[] = [
    { id: 'sources', label: 'Sources', items: allConnectors.filter((c) => c.sourceClass) },
    { id: 'services', label: 'Services', items: allConnectors.filter((c) => !c.sourceClass) },
  ];

  return (
    <>
      <Screen id="hub" state={state} title="Hub" description={HUB_DESCRIPTION} error={queries.find((q) => q.error)?.error}>
        <div className="hub">
          <HubOverview
            maxPlugins={maxPlugins.data ?? []}
            extensions={extensions.data ?? []}
            connectors={allConnectors}
            onGo={go}
            onOpenExtension={openExtension}
            onOpenConnector={openConnector}
            onSignIn={(id) => void signIn.run(id)}
          />

          <section className="hub__section" aria-labelledby="hub-extensions" ref={(el) => void (sections.current.extensions = el)}>
            <SectionLabel
              id="hub-extensions"
              aside={
                <Button variant="ghost" size="sm" icon={BookOpen} onClick={() => set({ sdk: '1' })}>
                  The SDK document
                </Button>
              }
            >
              Extensions
            </SectionLabel>
            <p className="hub__sentence">Packages built on the Sthyra SDK. Each command declares its level. Open one to see its commands, settings and runs.</p>
            {(extensions.data ?? []).length === 0 ? (
              <EmptyState size="sm" title="No Extensions are installed." />
            ) : (
              <ul className="hub-grid hub-grid--extensions" aria-label="Extensions">
                {(extensions.data ?? []).map((e) => (
                  <li key={e.id}>
                    <ExtensionCard
                      extension={e}
                      selected={extensionId === e.id}
                      pending={switcher.pendingId === e.id}
                      onOpen={() => openExtension(e.id)}
                      onToggle={(checked) => void switcher.request(e.id, e.name, checked)}
                    />
                  </li>
                ))}
              </ul>
            )}
            {switcher.error && (
              <p className="tone-danger hub-sheet__error" role="alert">
                {switcher.error.message}
              </p>
            )}
          </section>

          <section className="hub__section" aria-labelledby="hub-connectors" ref={(el) => void (sections.current.connectors = el)}>
            <SectionLabel id="hub-connectors">Connectors</SectionLabel>
            <p className="hub__sentence">Signed-in links to outside services. Keys never leave the Guard.</p>
            {allConnectors.length === 0 ? (
              <EmptyState size="sm" title="No Connectors are set up." />
            ) : (
              groups
                .filter((group) => group.items.length > 0)
                .map((group) => (
                  <div key={group.id} className="hub-group">
                    <h3 className="hub-group__label label" id={`hub-connectors-${group.id}`}>
                      {group.label}
                    </h3>
                    <ul className="hub-grid hub-grid--connectors" aria-labelledby={`hub-connectors-${group.id}`}>
                      {group.items.map((c) => (
                        <li key={c.id}>
                          <ConnectorCard
                            connector={c}
                            selected={connectorId === c.id}
                            onOpen={() => openConnector(c.id)}
                            onSignIn={() => void signIn.run(c.id)}
                            onSignOut={() => void signOut.run(c.id)}
                          />
                        </li>
                      ))}
                    </ul>
                  </div>
                ))
            )}
            {(signIn.error ?? signOut.error) && (
              <p className="tone-danger hub-sheet__error" role="alert">
                {(signIn.error ?? signOut.error)!.message}
              </p>
            )}
            <Notice tone="info">On an NDA Project, Connectors that send pictures are refused by the Guard.</Notice>
          </section>

          <section className="hub__section" aria-labelledby="hub-max-software" ref={(el) => void (sections.current['max-software'] = el)}>
            <SectionLabel id="hub-max-software" aside={<Tag>Read-only</Tag>}>
              Max Plugins
            </SectionLabel>
            <p className="hub__sentence">Vendor software inside 3ds Max. Sthyra OS detects it and checks its version. It never installs, updates or licenses it.</p>
            {maxNotRunning && (
              <Notice tone="info" testId="max-not-running">
                {MAX_NOT_RUNNING}
              </Notice>
            )}
            {(maxPlugins.data ?? []).length === 0 ? (
              <EmptyState size="sm" title="No Max Plugins were detected." />
            ) : (
              <ul className="hub-tiles" aria-label="Max Plugins">
                {(maxPlugins.data ?? []).map((p) => (
                  <MaxPluginTile key={p.id} item={p} />
                ))}
              </ul>
            )}
          </section>
        </div>
      </Screen>
      {switcher.dialog}
      {extensionId && <ExtensionSheet extensionId={extensionId} onClose={() => set({ extension: null })} />}
      {connectorId && <ConnectorSheet connectorId={connectorId} onClose={() => set({ connector: null })} />}
      {sdk && <SdkSheet onClose={() => set({ sdk: null })} />}
    </>
  );
}
