import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import type { HoldingItem, LinkCheck } from '../../../guard/types';
import { useGuardAction } from '../../../guard/react';
import { Button, Checkbox, Notice, SourceClassTag, TextField, useToast } from '../../../components';
import { ARTIST_PRESENT, ARTIST_PRESENT_FIRST } from './sourcesText';

/** "Paste a link": the Guard says which Source it is, its class, and whether Sthyra OS may fetch it. */
export function PasteLink() {
  const toast = useToast();
  const [address, setAddress] = useState('');
  const [answer, setAnswer] = useState<LinkCheck | null>(null);
  const [present, setPresent] = useState(false);
  const [fetched, setFetched] = useState<HoldingItem | null>(null);
  const check = useGuardAction((g, text: string) => g.library.checkLink(text));
  const fetchLink = useGuardAction((g, text: string, artistPresent: boolean) => g.library.fetchLink(text, { artistPresent }));

  const onCheck = async (event: FormEvent) => {
    event.preventDefault();
    setAnswer(null);
    setFetched(null);
    setPresent(false);
    fetchLink.clearError();
    const result = await check.run(address);
    if (result) setAnswer(result);
  };

  const onFetch = async () => {
    if (!answer) return;
    const item = await fetchLink.run(answer.address, present);
    if (item) {
      setFetched(item);
      setPresent(false);
      toast.show(`${item.fileName} is in the Holding Folder, being checked.`, 'ok');
    }
  };

  const isAccount = answer?.sourceClass === 'account';

  return (
    <section className="paste-link" aria-label="Check a pasted link">
      <form className="paste-link__form" onSubmit={(event) => void onCheck(event)}>
        <TextField
          className="paste-link__field"
          label="Paste a link"
          value={address}
          onChange={(value) => {
            setAddress(value);
            check.clearError();
          }}
          placeholder="polyhaven.com/a/…"
          spellCheck={false}
          autoComplete="off"
          error={check.error?.message}
        />
        <Button type="submit" pending={check.pending}>
          Check
        </Button>
      </form>

      {answer && (
        <div className="paste-link__answer" data-link-allowed={answer.allowed} aria-live="polite">
          {answer.sourceId ? (
            <p className="paste-link__source">
              <span className="paste-link__source-name">{answer.sourceName}</span>
              {answer.sourceClass && <SourceClassTag sourceClass={answer.sourceClass} />}
            </p>
          ) : null}
          <p className="paste-link__reason">{answer.reason}</p>

          {answer.allowed && !fetched && (
            <div className="paste-link__fetch">
              {isAccount && <Checkbox label={ARTIST_PRESENT} checked={present} onChange={setPresent} />}
              <Button
                variant="primary"
                size="sm"
                pending={fetchLink.pending}
                disabledReason={isAccount && !present ? ARTIST_PRESENT_FIRST : null}
                onClick={() => void onFetch()}
              >
                Fetch into the Holding Folder
              </Button>
            </div>
          )}
          {fetchLink.error && (
            <Notice tone="danger" title="The Guard refused it">
              {fetchLink.error.message}
            </Notice>
          )}
          {fetched && (
            <p className="paste-link__done">
              {fetched.fileName} is in the Holding Folder. It is checked there before anything reaches the Library.{' '}
              <Link className="text-link" to={`/library?view=holding&holding=${fetched.id}`}>
                Open it in the Holding Folder
              </Link>
            </p>
          )}
        </div>
      )}
    </section>
  );
}
