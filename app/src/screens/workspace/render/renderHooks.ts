// The Render tab's search parameters. An unknown id and whether 3ds Max is free use the shared hooks in components.

import { useCallback } from 'react';
import { useSearchParams } from 'react-router';

/** Reads and writes one search parameter of the Render tab, replacing the address. */
export function useRenderParam(name: 'submit' | 'job' | 'outputs'): [string | null, (value: string | null) => void] {
  const [params, setParams] = useSearchParams();
  const set = useCallback(
    (value: string | null) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (value) next.set(name, value);
          else next.delete(name);
          return next;
        },
        { replace: true },
      ),
    [name, setParams],
  );
  return [params.get(name), set];
}
