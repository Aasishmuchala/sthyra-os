import type { HTMLAttributes } from 'react';
import './Card.css';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  padding?: 'none' | 'md' | 'lg';
  /** Adds hover and pressed styling. Wrap the card in a link or give it a button inside for behaviour. */
  interactive?: boolean;
}

export function Card({ padding = 'md', interactive = false, className, ...rest }: CardProps) {
  return (
    <div
      {...rest}
      className={['card', `card--pad-${padding}`, interactive ? 'card--interactive' : '', className ?? '']
        .filter(Boolean)
        .join(' ')}
    />
  );
}
