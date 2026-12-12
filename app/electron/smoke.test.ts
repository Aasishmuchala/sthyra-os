// Runs in the default environment: src/test/setup.ts needs a window, so the node docblock cannot be used.

import { createSmoke } from './smoke';

function harness(mode: 'sample' | 'stand-in' | 'carrier', problem: string | null = null) {
  const lines: string[] = [];
  const codes: number[] = [];
  const smoke = createSmoke({
    mode,
    print: (line) => lines.push(line),
    finish: (code) => codes.push(code),
    problem: () => problem,
    timeoutMs: 1000,
    settleMs: 100,
  });
  return { smoke, lines, codes };
}

describe('--smoke', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('prints SMOKE OK with the source and the method count the page reported, after the settling time, and exits 0', () => {
    const { smoke, lines, codes } = harness('stand-in');
    smoke.rendered({ source: 'stand-in', methods: 186 });
    expect(lines).toEqual([]);
    vi.advanceTimersByTime(100);
    expect(lines).toEqual(['SMOKE OK mode=stand-in source=stand-in methods=186']);
    expect(codes).toEqual([0]);
    smoke.rendered({ source: 'stand-in', methods: 186 });
    vi.advanceTimersByTime(2000);
    expect(lines).toHaveLength(1);
  });

  it('fails when something fails during the settling time', () => {
    const { smoke, lines, codes } = harness('sample');
    smoke.rendered({ source: 'sample', methods: 188 });
    smoke.fail('the CSP refused something');
    vi.advanceTimersByTime(1000);
    expect(lines).toEqual(['SMOKE FAIL mode=sample the CSP refused something']);
    expect(codes).toEqual([1]);
  });

  it('fails when the page rendered without a Guard, or with another source than the mode needs', () => {
    const first = harness('stand-in');
    first.smoke.rendered({ source: null, methods: null });
    expect(first.lines).toEqual(['SMOKE FAIL mode=stand-in the window rendered without a Guard']);
    const second = harness('stand-in');
    second.smoke.rendered({ source: 'sample', methods: 188 });
    expect(second.lines).toEqual(['SMOKE FAIL mode=stand-in the window rendered with source=sample']);
    const third = harness('carrier');
    third.smoke.rendered({ source: 'max', methods: 0 });
    expect(third.codes).toEqual([1]);
  });

  it('fails after the time limit with the Guard problem', () => {
    const { lines, codes } = harness('stand-in', 'The Guard could not start: uv was not found.');
    vi.advanceTimersByTime(1000);
    expect(lines).toEqual(['SMOKE FAIL mode=stand-in no first render within 1 s (The Guard could not start: uv was not found.)']);
    expect(codes).toEqual([1]);
  });
});
