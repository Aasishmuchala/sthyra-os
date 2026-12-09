import { useId, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import './Checkbox.css';

export interface CheckboxProps {
  label: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  description?: ReactNode;
  /** Disables the box and shows the reason as visible text. */
  disabledReason?: string | null;
  disabled?: boolean;
  className?: string;
}

export function Checkbox({ label, checked, onChange, description, disabledReason, disabled, className }: CheckboxProps) {
  const id = useId();
  const isDisabled = Boolean(disabled || disabledReason);
  const describedBy = [description ? `${id}-desc` : '', disabledReason ? `${id}-reason` : ''].filter(Boolean).join(' ');
  return (
    <div className={['checkbox', isDisabled ? 'is-disabled' : '', className ?? ''].filter(Boolean).join(' ')}>
      <span className="checkbox__box-wrap">
        <input
          id={id}
          type="checkbox"
          className="checkbox__input"
          checked={checked}
          disabled={isDisabled}
          aria-describedby={describedBy || undefined}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span className="checkbox__box" aria-hidden>
          <Check size={12} strokeWidth={3} />
        </span>
      </span>
      <span className="checkbox__text">
        <label htmlFor={id} className="checkbox__label">
          {label}
        </label>
        {description && (
          <span className="checkbox__description" id={`${id}-desc`}>
            {description}
          </span>
        )}
        {disabledReason && (
          <span className="checkbox__reason" id={`${id}-reason`}>
            {disabledReason}
          </span>
        )}
      </span>
    </div>
  );
}
