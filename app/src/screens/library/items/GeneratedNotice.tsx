import { useState } from 'react';
import type { LibraryItemDetail } from '../../../guard/types';
import { useGuardAction } from '../../../guard/react';
import { Button, ConfirmDialog, Notice, When, useToast } from '../../../components';
import { GENERATED_LINE, PROMOTED_LINE, PROMOTE_CONFIRM } from './itemsText';

/** A Generated Asset: the notice, "Promote", and who promoted it and when. */
export function GeneratedNotice({ item }: { item: LibraryItemDetail }) {
  const toast = useToast();
  const promote = useGuardAction((g, id: string) => g.library.promoteGenerated(id));
  const [confirming, setConfirming] = useState(false);
  const promoted = item.promotedBy !== null;

  const confirm = async () => {
    const result = await promote.run(item.id);
    setConfirming(false);
    if (result) toast.show(`${item.name} is promoted.`, 'ok');
    else toast.show('It could not be promoted.', 'danger');
  };

  return (
    <>
      <Notice
        tone="info"
        title="Generated Asset"
        actions={
          promoted ? undefined : (
            <Button size="sm" onClick={() => setConfirming(true)}>
              Promote
            </Button>
          )
        }
      >
        <p>{promoted ? PROMOTED_LINE : GENERATED_LINE}</p>
        {promoted && item.promotedAt && (
          <p className="item-promoted" data-testid="promoted-by">
            Promoted by {item.promotedBy} · <When iso={item.promotedAt} />
          </p>
        )}
      </Notice>
      <ConfirmDialog
        open={confirming}
        title={`Promote ${item.name}?`}
        body={PROMOTE_CONFIRM}
        confirmLabel="Promote"
        pending={promote.pending}
        onConfirm={() => void confirm()}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}
