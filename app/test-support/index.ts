export { createGuardUnderTest, underParity } from './guardUnderTest';

import { underParity } from './guardUnderTest';

/** `it` normally; skipped under the parity run, for tests that cannot run over the wire. */
export const itLocal: typeof it = (underParity() ? it.skip : it) as typeof it;
