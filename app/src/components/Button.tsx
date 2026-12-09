import { useId, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { LoaderCircle } from 'lucide-react';
import { renderIcon, type IconLike } from './icon';
import './Button.css';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'md' | 'sm';
  icon?: IconLike;
  /** Shows a spinner, keeps the label, and blocks further clicks. */
  pending?: boolean;
  /** Disables the button and shows the reason as visible text beside it. */
  disabledReason?: string | null;
  children?: ReactNode;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  pending = false,
  disabledReason,
  disabled,
  className,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  const reasonId = useId();
  const isDisabled = Boolean(disabled || disabledReason || pending);
  const iconSize = size === 'sm' ? 14 : 16;
  const button = (
    <button
      {...rest}
      type={type}
      className={['btn', `btn--${variant}`, `btn--${size}`, pending ? 'is-pending' : '', className ?? '']
        .filter(Boolean)
        .join(' ')}
      disabled={isDisabled}
      aria-busy={pending || undefined}
      aria-describedby={disabledReason ? reasonId : rest['aria-describedby']}
    >
      {pending ? (
        <LoaderCircle className="btn__icon spin" size={iconSize} strokeWidth={1.75} aria-hidden />
      ) : icon ? (
        <span className="btn__icon">{renderIcon(icon, iconSize)}</span>
      ) : null}
      {children !== undefined && children !== null && <span className="btn__text">{children}</span>}
    </button>
  );
  if (!disabledReason) return button;
  return (
    <span className="btn-wrap">
      {button}
      <span className="btn-wrap__reason" id={reasonId}>
        {disabledReason}
      </span>
    </span>
  );
}
