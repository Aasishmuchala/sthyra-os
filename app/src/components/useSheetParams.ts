// Sheets addressed by a search parameter (plan N1): read and write the parameters, and an id the Guard does not
// know said once in a toast and removed.

import { useCallback, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router';
import type { GuardQuery } from '../guard/react';
import { useToast } from './Toast';

/** Reads and writes search parameters on the current route, keeping the others. `null` removes one. */
export function useSheetParams() {
  const [params, setParams] = useSearchParams();
  const set = useCallback(
    (changes: Record<string, string | null>, replace = false) => {
      setParams(
        (prev) => {
          const out = new URLSearchParams(prev);
          for (const [key, value] of Object.entries(changes)) {
            if (value === null) out.delete(key);
            else out.set(key, value);
          }
          return out;
        },
        { replace },
      );
    },
    [setParams],
  );
  return { params, set };
}

/**
 * A sheet opened with an id the Guard does not know: say so once per visit and remove the parameter.
 * Once the parameter is gone the marker resets, so a second visit to the same unknown id says so again.
 */
export function useUnknownParam(id: string | null, unknown: boolean, message: string, remove: () => void) {
  const toast = useToast();
  const reported = useRef<string | null>(null);
  useEffect(() => {
    if (id === null) reported.current = null;
  }, [id]);
  useEffect(() => {
    if (!unknown || id === null || reported.current === id) return;
    reported.current = id;
    toast.show(message, 'danger');
    remove();
  }, [unknown, id, message, toast, remove]);
}

/**
 * The same, when the Guard answers `not-found` for the sheet's query. Returns true while the id is unknown, so the
 * sheet renders nothing. Pass `leaving` while the sheet closes itself (the item went away on purpose).
 */
export function useUnknownId(id: string | null, query: GuardQuery<unknown>, message: string, onClose: () => void, leaving = false): boolean {
  const unknown = id !== null && query.state === 'error' && query.error?.code === 'not-found';
  useUnknownParam(id, unknown && !leaving, message, onClose);
  return unknown;
}
