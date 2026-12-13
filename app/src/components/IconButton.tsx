import { useId, type ButtonHTMLAttributes } from 'react';
import { renderIcon, type IconLike } from './icon';
import './IconButton.css';

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  /** The accessible name and the tooltip. */
  label: string;
  icon: IconLike;
  size?: 'md' | 'sm';
  /** A toggle's state; sets aria-pressed. */
  pressed?: boolean;
  /** Disables the button and says why: in the tooltip and to a screen reader. */
  disabledReason?: string | null;
}

export function IconButton({
  label,
  icon,
  size = 'md',
  pressed,
  disabledReason,
  disabled,
  className,
  type = 'button',
  ...rest
}: IconButtonProps) {
  const reasonId = useId();
  return (
    <>
      <button
        {...rest}
        type={type}
        aria-label={label}
        title={disabledReason ? `${label}. ${disabledReason}` : label}
        aria-pressed={pressed}
        disabled={Boolean(disabled || disabledReason)}
        aria-describedby={disabledReason ? reasonId : rest['aria-describedby']}
        className={['icon-btn', `icon-btn--${size}`, className ?? ''].filter(Boolean).join(' ')}
      >
        {renderIcon(icon, size === 'sm' ? 14 : 16)}
      </button>
      {disabledReason && (
        <span className="sr-only" id={reasonId}>
          {disabledReason}
        </span>
      )}
    </>
  );
}
