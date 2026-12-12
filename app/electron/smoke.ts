// `--smoke`: the window loads hidden; when the page's first render reports back (preload.cts, from the marks
// src/main.tsx sets) and nothing fails for a short settling time after it (a font or picture the CSP refuses comes in
// late), one line is printed and the app exits: `SMOKE OK mode=<m> source=<s> methods=<n>` and 0, or
// `SMOKE FAIL mode=<m> <reason>` and 1, also after 60 s with no render. No Electron import.

import type { GuardFlag } from './paths.js';

export interface SmokeOptions {
  mode: GuardFlag;
  print(line: string): void;
  /** Stops what the app started and exits with `code`. */
  finish(code: number): void;
  /** The Guard's last start problem, added to a failure's reason. */
  problem?(): string | null;
  timeoutMs?: number;
  settleMs?: number;
}

export interface Smoke {
  /** What the page reported after its first render: `{ source, methods }`. */
  rendered(report: unknown): void;
  fail(reason: string): void;
}

/** The answer source each mode's window must render with. */
const EXPECTED_SOURCE: Record<GuardFlag, string> = { sample: 'sample', 'stand-in': 'stand-in', carrier: 'max' };

export function createSmoke({ mode, print, finish, problem, timeoutMs = 60000, settleMs = 1500 }: SmokeOptions): Smoke {
  let done = false;
  let reported = false;
  let settle: ReturnType<typeof setTimeout> | undefined;

  function end(code: number, line: string) {
    if (done) return;
    done = true;
    clearTimeout(timer);
    clearTimeout(settle);
    print(line);
    finish(code);
  }

  function fail(reason: string) {
    const extra = problem?.();
    end(1, `SMOKE FAIL mode=${mode} ${reason}${extra ? ` (${extra})` : ''}`);
  }

  const timer = setTimeout(() => fail(`no first render within ${Math.round(timeoutMs / 1000)} s`), timeoutMs);

  return {
    rendered(report) {
      if (done || reported) return;
      reported = true;
      const record = typeof report === 'object' && report !== null ? (report as Record<string, unknown>) : {};
      const source = typeof record.source === 'string' ? record.source : null;
      const methods = typeof record.methods === 'number' && Number.isInteger(record.methods) ? record.methods : null;
      if (source === null || methods === null) return fail('the window rendered without a Guard');
      if (source !== EXPECTED_SOURCE[mode]) return fail(`the window rendered with source=${source}`);
      if (methods <= 0) return fail('the window rendered with a Guard that has no methods');
      const line = `SMOKE OK mode=${mode} source=${source} methods=${methods}`;
      settle = setTimeout(() => end(0, line), settleMs);
    },
    fail,
  };
}
