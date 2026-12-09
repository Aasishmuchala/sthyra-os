import { useId, type ReactNode } from 'react';
import './Switch.css';

export interface SwitchProps {
  /** The accessible name, such as "MatForge on". */
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  description?: ReactNode;
  disabledReason?: string | null;
  disabled?: boolean;
  /** Keeps the label for assistive technology only (for table cells). */
  hideLabel?: boolean;
  pending?: boolean;
  className?: string;
}

export function Switch({ label, checked, onChange, description, disabledReason, disabled, hideLabel = false, pending = false, className }: SwitchProps) {
  const id = useId();
  const isDisabled = Boolean(disabled || disabledReason || pending);
  const describedBy = [description ? `${id}-desc` : '', disabledReason ? `${id}-reason` : ''].filter(Boolean).join(' ');
  return (
    <div className={['switch', isDisabled ? 'is-disabled' : '', pending ? 'is-pending' : '', className ?? ''].filter(Boolean).join(' ')}>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={hideLabel ? label : undefined}
        aria-labelledby={hideLabel ? undefined : `${id}-label`}
        aria-describedby={describedBy || undefined}
        aria-busy={pending || undefined}
        disabled={isDisabled}
        className="switch__track"
        onClick={() => onChange(!checked)}
      >
        <span className="switch__thumb" aria-hidden />
      </button>
      {(!hideLabel || description || disabledReason) && (
        <span className="switch__text">
          {!hideLabel && (
            <label htmlFor={id} id={`${id}-label`} className="switch__label">
              {label}
            </label>
          )}
          {description && (
            <span className="switch__description" id={`${id}-desc`}>
              {description}
            </span>
          )}
          {disabledReason && (
            <span className="switch__reason" id={`${id}-reason`}>
              {disabledReason}
            </span>
          )}
        </span>
      )}
    </div>
  );
}
