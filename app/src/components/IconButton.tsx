import type { ButtonHTMLAttributes } from 'react';
import { renderIcon, type IconLike } from './icon';
import './IconButton.css';

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  /** The accessible name and the tooltip. */
  label: string;
  icon: IconLike;
  size?: 'md' | 'sm';
  /** A toggle's state; sets aria-pressed. */
  pressed?: boolean;
}

export function IconButton({ label, icon, size = 'md', pressed, className, type = 'button', ...rest }: IconButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      className={['icon-btn', `icon-btn--${size}`, className ?? ''].filter(Boolean).join(' ')}
    >
      {renderIcon(icon, size === 'sm' ? 14 : 16)}
    </button>
  );
}
