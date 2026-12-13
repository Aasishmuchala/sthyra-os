// Keys: where each is kept, what uses it, and store, replace or remove. Never a key's value: the Guard has none to give.

import { useState } from 'react';
import type { KeyEntry } from '../../guard/types';
import { useGuardAction } from '../../guard/react';
import { Button, ConfirmDialog, DataTable, Notice, SectionLabel, When, useToast, type DataTableColumn } from '../../components';
import { KEY_STORED_LABEL } from './settingsText';

interface KeysSectionProps {
  keys: KeyEntry[];
  /** Opens the key dialog for one key. */
  onStore: (keyId: string) => void;
}

export function KeysSection({ keys, onStore }: KeysSectionProps) {
  const toast = useToast();
  const [removing, setRemoving] = useState<KeyEntry | null>(null);
  const remove = useGuardAction((g, keyId: string) => g.settings.removeKey(keyId));

  const confirmRemove = async () => {
    if (!removing) return;
    const name = removing.name;
    if (await remove.run(removing.id)) {
      setRemoving(null);
      toast.show(`The ${name} key is removed.`, 'ok');
    }
  };

  const columns: DataTableColumn<KeyEntry>[] = [
    {
      key: 'name',
      header: 'Name',
      render: (k) => (
        <span className="settings-key">
          <span className="settings-key__name">{k.name}</span>
          <span className="settings-key__used">{k.usedBy.join('; ')}</span>
        </span>
      ),
    },
    {
      key: 'stored',
      header: 'Stored',
      width: 200,
      render: (k) => (k.present ? KEY_STORED_LABEL : <span className="tone-muted">Not set</span>),
    },
    {
      key: 'used',
      header: 'Last used',
      width: 120,
      render: (k) => (k.lastUsedAt ? <When iso={k.lastUsedAt} /> : <span className="tone-muted">–</span>),
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      width: 190,
      align: 'right',
      render: (k) => (
        <span className="settings-row-actions">
          <Button size="sm" variant="secondary" onClick={() => onStore(k.id)} aria-label={`${k.present ? 'Replace' : 'Store a key'}: ${k.name}`}>
            {k.present ? 'Replace' : 'Store a key'}
          </Button>
          {k.present && (
            <Button size="sm" variant="ghost" onClick={() => setRemoving(k)} aria-label={`Remove: ${k.name}`}>
              Remove
            </Button>
          )}
        </span>
      ),
    },
  ];

  return (
    <section className="settings__section" aria-labelledby="settings-keys">
      <SectionLabel id="settings-keys">Keys</SectionLabel>
      <p className="settings__sentence">Keys are stored in the Windows credential store and used only inside the Guard. Sthyra OS never shows a key.</p>
      <DataTable caption="Keys" columns={columns} rows={keys} rowKey={(k) => k.id} empty={<span className="tone-muted">No key is needed yet.</span>} />

      <ConfirmDialog
        open={removing !== null}
        title={removing ? `Remove the ${removing.name} key?` : 'Remove the key?'}
        tone="danger"
        confirmLabel="Remove the key"
        pending={remove.pending}
        onCancel={() => {
          remove.clearError();
          setRemoving(null);
        }}
        onConfirm={() => void confirmRemove()}
        body={
          removing && (
            <div className="settings-remove">
              <p>These stop working until a key is stored again:</p>
              <ul className="settings-remove__list">
                {removing.usedBy.map((use) => (
                  <li key={use}>{use}</li>
                ))}
              </ul>
              <p className="tone-muted">The key is deleted from the Windows credential store. Nothing else changes.</p>
              {remove.error && <Notice tone="danger">{remove.error.message}</Notice>}
            </div>
          )
        }
      />
    </section>
  );
}
