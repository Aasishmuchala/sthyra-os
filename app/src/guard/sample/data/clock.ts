// Sample timestamps are offsets from now() at start-up, so "12 min ago" stays true whenever the app is opened.

export interface Clock {
  now: Date;
  /** n minutes before now. */
  min(n: number): string;
  /** n hours before now. */
  h(n: number): string;
  /** n days before now. */
  d(n: number): string;
}

export function makeClock(now: Date): Clock {
  const t = now.getTime();
  const at = (ms: number) => new Date(t - ms).toISOString();
  return {
    now,
    min: (n) => at(n * 60_000),
    h: (n) => at(n * 3_600_000),
    d: (n) => at(n * 86_400_000),
  };
}

export const media = (file: string, alt: string) => ({ src: `sample-media/${file}`, alt });
