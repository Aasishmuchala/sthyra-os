// React access to the Guard. Screens use only these hooks and the types.

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { GuardClient } from './client';
import { GuardError, type Topic } from './types';

const GuardContext = createContext<GuardClient | null>(null);

export function GuardProvider({ guard, children }: { guard: GuardClient; children: ReactNode }) {
  return <GuardContext.Provider value={guard}>{children}</GuardContext.Provider>;
}

export function useGuard(): GuardClient {
  const guard = useContext(GuardContext);
  if (!guard) throw new Error('useGuard needs a GuardProvider above it.');
  return guard;
}

function toGuardError(error: unknown): GuardError {
  if (error instanceof GuardError) return error;
  const message = error instanceof Error ? error.message : String(error);
  return new GuardError('invalid-state', message);
}

export interface GuardQuery<T> {
  data: T | undefined;
  state: 'loading' | 'ready' | 'error';
  error: GuardError | null;
  reload(): void;
}

/**
 * Loads data from the Guard and refetches when one of `topics` is emitted.
 * A refetch caused by an event keeps the old data and stays 'ready'.
 */
export function useGuardQuery<T>(load: (g: GuardClient) => Promise<T>, deps: unknown[], topics: Topic[]): GuardQuery<T> {
  const guard = useGuard();
  const [data, setData] = useState<T | undefined>(undefined);
  const [state, setState] = useState<GuardQuery<T>['state']>('loading');
  const [error, setError] = useState<GuardError | null>(null);
  const loadRef = useRef(load);
  loadRef.current = load;
  const requestRef = useRef(0);
  const mountedRef = useRef(true);
  const topicsKey = topics.join('|');

  const run = useCallback(
    (quiet: boolean) => {
      const id = ++requestRef.current;
      if (!quiet) setState('loading');
      loadRef.current(guard).then(
        (value) => {
          if (!mountedRef.current || id !== requestRef.current) return;
          setData(value);
          setError(null);
          setState('ready');
        },
        (reason: unknown) => {
          if (!mountedRef.current || id !== requestRef.current) return;
          setError(toGuardError(reason));
          setState('error');
        },
      );
    },
    [guard],
  );

  useEffect(() => {
    mountedRef.current = true;
    run(false);
    return () => {
      mountedRef.current = false;
      requestRef.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guard, run, ...deps]);

  useEffect(() => {
    const wanted = new Set(topicsKey.split('|').filter(Boolean));
    if (wanted.size === 0) return undefined;
    return guard.subscribe((event) => {
      if (wanted.has(event.topic)) run(true);
    });
  }, [guard, run, topicsKey]);

  const reload = useCallback(() => run(true), [run]);
  return { data, state, error, reload };
}

export interface GuardAction<A extends unknown[], R> {
  run(...args: A): Promise<R | undefined>;
  pending: boolean;
  error: GuardError | null;
  clearError(): void;
}

/** Runs one Guard method. It never throws into React: a failure is kept in `error` and run resolves undefined. */
export function useGuardAction<A extends unknown[], R>(run: (g: GuardClient, ...args: A) => Promise<R>): GuardAction<A, R> {
  const guard = useGuard();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<GuardError | null>(null);
  const runRef = useRef(run);
  runRef.current = run;
  const mountedRef = useRef(true);
  const countRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const execute = useCallback(
    async (...args: A): Promise<R | undefined> => {
      countRef.current += 1;
      setPending(true);
      setError(null);
      try {
        return await runRef.current(guard, ...args);
      } catch (reason) {
        if (mountedRef.current) setError(toGuardError(reason));
        return undefined;
      } finally {
        countRef.current -= 1;
        if (mountedRef.current && countRef.current === 0) setPending(false);
      }
    },
    [guard],
  );

  const clearError = useCallback(() => setError(null), []);
  return { run: execute, pending, error, clearError };
}
