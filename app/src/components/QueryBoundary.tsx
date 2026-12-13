import type { ReactNode } from 'react';
import type { GuardQuery } from '../guard/react';
import { Button } from './Button';
import { Notice } from './Notice';
import { Skeleton } from './Skeleton';

export interface QueryBoundaryProps<T> {
  query: GuardQuery<T>;
  /** Shown while the first load is under way. Default: a few quiet lines. */
  skeleton?: ReactNode;
  /** Names what is loading, for a screen reader. */
  label?: string;
  children: (data: T) => ReactNode;
}

/** Loading, error and ready for one Guard query. It adds no wrapper around the ready content. */
export function QueryBoundary<T>({ query, skeleton, label = 'Loading', children }: QueryBoundaryProps<T>) {
  if (query.data === undefined && query.state === 'error') {
    return (
      <Notice
        tone="danger"
        title="This could not be loaded"
        actions={
          <Button size="sm" onClick={() => query.reload()}>
            Try again
          </Button>
        }
      >
        {query.error?.message ?? 'The Guard did not answer.'}
      </Notice>
    );
  }
  if (query.data === undefined) {
    return (
      <div aria-busy="true">
        <span className="sr-only">{label}</span>
        {skeleton ?? <Skeleton lines={3} />}
      </div>
    );
  }
  return <>{children(query.data)}</>;
}
