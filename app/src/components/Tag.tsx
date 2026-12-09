import type { HTMLAttributes, ReactNode } from 'react';
import { renderIcon, type IconLike } from './icon';
import './Tag.css';

export interface TagProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: 'neutral' | 'accent' | 'ok' | 'warning' | 'danger';
  icon?: IconLike;
  children: ReactNode;
}

/** A small outlined tag. Only `accent` has a (very light) fill. */
export function Tag({ tone = 'neutral', icon, className, children, ...rest }: TagProps) {
  return (
    <span {...rest} className={['tag', `tag--${tone}`, className ?? ''].filter(Boolean).join(' ')}>
      {icon && <span className="tag__icon">{renderIcon(icon, 12, 2)}</span>}
      <span className="tag__text">{children}</span>
    </span>
  );
}

export function SampleTag() {
  return <Tag className="tag--sample">Sample</Tag>;
}
