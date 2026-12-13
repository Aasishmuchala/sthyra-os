// Runs the 20 vector files against a Guard server over the wire (see test-support/).
// STHYRA_GUARD_UNDER_TEST: `python` (default) or `loopback`.

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    include: ['src/guard/sample/*.vectors.test.ts', 'src/guard/sample/*.review.test.ts', 'src/guard/sample/areas/*.vectors.test.ts'],
    globalSetup: ['./test-support/parity.globalSetup.ts'],
    setupFiles: ['./test-support/parity.setup.ts'],
    testTimeout: 30000,
    env: { STHYRA_GUARD_UNDER_TEST: process.env.STHYRA_GUARD_UNDER_TEST ?? 'python' },
  },
});
