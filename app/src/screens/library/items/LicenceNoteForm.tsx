import { useState, type FormEvent } from 'react';
import { PenLine } from 'lucide-react';
import { useGuardAction } from '../../../guard/react';
import { Button, Notice, TextField, useToast } from '../../../components';
import { NOTE_ONCE_LINE } from './itemsText';

/** "Write a Licence Note" for an item whose source is unknown. Saved once. */
export function LicenceNoteForm({ itemId }: { itemId: string }) {
  const toast = useToast();
  const write = useGuardAction((g, source: string, licence: string, account: string) =>
    g.library.writeLicenceNote(itemId, { source, licence, account: account || null, date: '' }),
  );
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState('');
  const [licence, setLicence] = useState('');
  const [account, setAccount] = useState('');

  if (!open) {
    return (
      <Button size="sm" icon={PenLine} onClick={() => setOpen(true)}>
        Write a Licence Note
      </Button>
    );
  }

  const missing = !source.trim() ? 'Say where it came from first.' : !licence.trim() ? 'Write its licence first.' : null;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (missing) return;
    const saved = await write.run(source.trim(), licence.trim(), account.trim());
    if (saved) toast.show('Licence Note saved.', 'ok');
  };

  return (
    <form className="licence-form" aria-label="Write a Licence Note" onSubmit={save}>
      <TextField label="Source" value={source} onChange={setSource} hint="Where it came from: a Source, a vendor or the studio's own work." data-autofocus />
      <TextField label="Licence" value={licence} onChange={setLicence} />
      <TextField label="Account" value={account} onChange={setAccount} hint="Leave empty when no account was used." />
      <p className="licence-form__once">{NOTE_ONCE_LINE}</p>
      {write.error && <Notice tone="danger">{write.error.message}</Notice>}
      <div className="licence-form__actions">
        <Button variant="ghost" size="sm" onClick={() => setOpen(false)} disabled={write.pending}>
          Cancel
        </Button>
        <Button variant="primary" size="sm" type="submit" pending={write.pending} disabledReason={missing}>
          Save the Licence Note
        </Button>
      </div>
    </form>
  );
}
