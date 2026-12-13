// What set-up puts on a navigation it starts itself (the Library folders link, and finishing),
// so the first-run gate lets it through.

export const FROM_SET_UP = { fromSetUp: true } as const;

export const startedBySetUp = (state: unknown): boolean =>
  typeof state === 'object' && state !== null && (state as { fromSetUp?: unknown }).fromSetUp === true;
