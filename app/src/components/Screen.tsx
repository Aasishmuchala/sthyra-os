import type { ReactNode } from 'react';
import type { GuardError } from '../guard/types';
import { Notice } from './Notice';
import { Skeleton } from './Skeleton';
import './Screen.css';

export interface ScreenProps {
  /** Sets data-screen. */
  id: string;
  state: 'loading' | 'ready' | 'error';
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  error?: GuardError | Error | string | null;
  /** When false the screen fills the height and its children manage their own scrolling. Default true. */
  scroll?: boolean;
  width?: 'full' | 'reading';
  className?: string;
  children?: ReactNode;
}

/** The one <main> on a page. Shows a skeleton while loading and a notice on error. */
export function Screen({ id, state, title, description, actions, error, scroll = true, width = 'full', className, children }: ScreenProps) {
  const message = typeof error === 'string' ? error : error?.message;
  return (
    <main
      data-screen={id}
      data-state={state}
      aria-busy={state === 'loading' || undefined}
      className={['screen', scroll ? 'screen--scroll' : 'screen--fixed', `screen--${width}`, className ?? ''].filter(Boolean).join(' ')}
    >
      <div className="screen__inner">
        {(title || actions) && (
          <header className="screen__header">
            <div className="screen__titles">
              {title && <h1 className="screen__title">{title}</h1>}
              {description && <p className="screen__description">{description}</p>}
            </div>
            {actions && <div className="screen__actions">{actions}</div>}
          </header>
        )}
        {!title && description && <p className="screen__description screen__description--alone">{description}</p>}
        {state === 'loading' && (
          <div className="screen__loading">
            <span className="sr-only">Loading</span>
            <Skeleton height={160} />
            <Skeleton lines={4} />
          </div>
        )}
        {state === 'error' && (
          <Notice tone="danger" title="This could not be loaded">
            {message ?? 'The Guard did not answer.'}
          </Notice>
        )}
        {state === 'ready' && children}
      </div>
    </main>
  );
}
