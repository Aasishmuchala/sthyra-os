// Money is integer cents everywhere.

import type { SpendSummary } from './types';
import { formatUsd } from '../lib/format';

export { formatUsd };

/** at-cap when spend >= cap, warning from 80% of the cap, else ok. */
export function spendStatus(spendCents: number, capCents: number): SpendSummary['status'] {
  if (spendCents >= capCents) return 'at-cap';
  if (spendCents * 100 >= capCents * 80) return 'warning';
  return 'ok';
}

/** Whole percent of the cap, rounded down. */
export function percentOfCap(spendCents: number, capCents: number): number {
  if (capCents <= 0) return 100;
  return Math.floor((spendCents * 100) / capCents);
}
