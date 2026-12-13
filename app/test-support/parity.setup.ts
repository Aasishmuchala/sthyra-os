// After each parity test: if any call it made was answered "Not built yet.", record its full name.

import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// The global setup names this run's list (beside its JSON report); the shared default is the fallback.
const LIST = process.env.STHYRA_PARITY_NOTBUILT ?? fileURLToPath(new URL('../../.router/logs/parity-notbuilt.jsonl', import.meta.url));
type Marked = typeof globalThis & { __sthyraNotBuilt?: boolean };

beforeEach(() => {
  (globalThis as Marked).__sthyraNotBuilt = false;
});

afterEach(() => {
  const marked = globalThis as Marked;
  if (!marked.__sthyraNotBuilt) return;
  marked.__sthyraNotBuilt = false;
  const name = expect.getState().currentTestName ?? '';
  mkdirSync(dirname(LIST), { recursive: true });
  appendFileSync(LIST, `${JSON.stringify({ name })}\n`);
});
