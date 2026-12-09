// Money and When: values shown the same way on every screen.

import { useGuard } from '../guard/react';
import { formatDateTime, formatUsd, formatWhen } from '../lib/format';

export function Money({ cents, className }: { cents: number; className?: string }) {
  return <span className={['num', className ?? ''].filter(Boolean).join(' ')}>{formatUsd(cents)}</span>;
}

/** A time relative to the Guard's clock ("12 min ago"); the exact time is in the tooltip. */
export function When({ iso, className }: { iso: string; className?: string }) {
  const guard = useGuard();
  return (
    <time dateTime={iso} title={formatDateTime(iso)} className={className}>
      {formatWhen(iso, guard.now())}
    </time>
  );
}
