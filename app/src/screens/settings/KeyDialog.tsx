// The key dialog (`?key=`). It belongs to the Guard: the typed text goes one way, into `settings.storeKey`, once.
// The text lives only in this dialog's own state. It is cleared the moment it is sent, on success and on failure,
// and is gone when the dialog closes. It never reaches the address, a toast, an error line, the title or storage.

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { KeyEntry } from '../../guard/types';
import { useGuard, useGuardQuery } from '../../guard/react';
import { Button, KeyValue, QueryBoundary, Sheet, Skeleton, TextField, useToast } from '../../components';
import { KEY_SENTENCE } from './settingsText';

interface KeyDialogProps {
  keyId: string;
  onClose: () => void;
}

export function KeyDialog({ keyId, onClose }: KeyDialogProps) {
  const toast = useToast();
  const query = useGuardQuery((g) => g.settings.get(), [], ['settings']);
  const entry = query.data?.keys.find((k) => k.id === keyId);
  const unknown = query.data !== undefined && !entry;

  const reported = useRef<string | null>(null);
  useEffect(() => {
    if (!unknown || reported.current === keyId) return;
    reported.current = keyId;
    toast.show('There is no such key.', 'danger');
    onClose();
  }, [unknown, keyId, toast, onClose]);

  if (unknown) return null;
  if (entry) return <KeyForm key={entry.id} entry={entry} onClose={onClose} />;

  // Loading, or the Guard did not answer: the same sheet, with the skeleton or the message and "Try again".
  return (
    <KeySheetFrame
      title="Key"
      onClose={onClose}
      body={
        <QueryBoundary query={query} label="Loading the key" skeleton={<Skeleton lines={3} />}>
          {() => null}
        </QueryBoundary>
      }
    />
  );
}

/** The sheet's frame, so loading and error read in the same place as the form. */
function KeySheetFrame({ title, onClose, body, footer }: { title: string; onClose: () => void; body: ReactNode; footer?: ReactNode }) {
  return (
    <Sheet open onClose={onClose} title={title} label="Key" side="center" width={480} dataSheet="key" footer={footer}>
      {body}
    </Sheet>
  );
}

function KeyForm({ entry, onClose }: { entry: KeyEntry; onClose: () => void }) {
  const guard = useGuard();
  const toast = useToast();
  const [entered, setEntered] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const formId = `key-form-${entry.id}`;

  const close = () => {
    setEntered('');
    setError(null);
    onClose();
  };

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (pending) return;
    let text = entered;
    setEntered('');
    setError(null);
    setPending(true);
    try {
      await guard.settings.storeKey(entry.id, text);
      text = '';
      setPending(false);
      toast.show(`The ${entry.name} key is stored.`, 'ok');
      onClose();
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : '';
      const typed = text.trim();
      text = '';
      setPending(false);
      // A message that repeats any of what was typed is never shown.
      setError(!message || (typed !== '' && message.includes(typed)) ? 'The key was not stored. Type it again.' : message);
    }
  };

  const title = entry.present ? `Replace the ${entry.name} key` : `Store the ${entry.name} key`;
  return (
    <KeySheetFrame
      title={title}
      onClose={close}
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form={formId} pending={pending}>
            Store
          </Button>
        </>
      }
      body={
        <form id={formId} className="key-dialog" onSubmit={(event) => void submit(event)} autoComplete="off" noValidate>
          <p className="key-dialog__sentence">{KEY_SENTENCE}</p>
          <TextField
            label={`${entry.name} key`}
            type="password"
            autoComplete="new-password"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            value={entered}
            onChange={(value) => {
              setEntered(value);
              if (error) setError(null);
            }}
            error={error}
            data-autofocus
          />
          <KeyValue
            rows={[
              { label: 'Kept in', value: 'Windows credential store' },
              { label: 'Used by', value: entry.usedBy.join('; ') },
              { label: 'Now', value: entry.present ? 'A key is stored. Storing a new one replaces it.' : 'No key is stored.' },
            ]}
          />
        </form>
      }
    />
  );
}
