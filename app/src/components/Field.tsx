// TextField, TextArea and Select share one frame: a visible label, the control, then a hint or an error.

import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { ChevronDown } from 'lucide-react';
import './Field.css';

interface FrameProps {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  hideLabel?: boolean;
  className?: string;
  children: ReactNode;
}

function FieldFrame({ id, label, hint, error, hideLabel, className, children }: FrameProps) {
  return (
    <div className={['field', error ? 'has-error' : '', className ?? ''].filter(Boolean).join(' ')}>
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'field__label'}>
        {label}
      </label>
      {children}
      {error ? (
        <p className="field__error" id={`${id}-msg`}>
          {error}
        </p>
      ) : hint ? (
        <p className="field__hint" id={`${id}-msg`}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

interface CommonProps {
  label: ReactNode;
  value: string;
  onChange: (value: string) => void;
  hint?: ReactNode;
  error?: ReactNode;
  /** Keeps the label for assistive technology only (for tables and composers). */
  hideLabel?: boolean;
  size?: 'md' | 'sm';
  className?: string;
}

export type TextFieldProps = CommonProps &
  Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'size' | 'className'> & {
    /** Text shown inside the control before the value, such as "$". */
    prefix?: string;
  };

export function TextField({ label, value, onChange, hint, error, hideLabel, size = 'md', className, prefix, id, type = 'text', ...rest }: TextFieldProps) {
  const ownId = useId();
  const fieldId = id ?? ownId;
  return (
    <FieldFrame id={fieldId} label={label} hint={hint} error={error} hideLabel={hideLabel} className={className}>
      <div className={['field__control', `field__control--${size}`, prefix ? 'has-prefix' : ''].filter(Boolean).join(' ')}>
        {prefix && (
          <span className="field__prefix" aria-hidden>
            {prefix}
          </span>
        )}
        <input
          {...rest}
          id={fieldId}
          type={type}
          className="field__input"
          value={value}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || hint ? `${fieldId}-msg` : undefined}
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
    </FieldFrame>
  );
}

export type TextAreaProps = CommonProps &
  Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange' | 'className'> & {
    /** No border, fill, radius or resize handle: for a text area set inside a frame that draws them and shows the focus (the chat composer). */
    bare?: boolean;
  };

export function TextArea({ label, value, onChange, hint, error, hideLabel, size = 'md', className, id, rows = 3, bare = false, ...rest }: TextAreaProps) {
  const ownId = useId();
  const fieldId = id ?? ownId;
  return (
    <FieldFrame id={fieldId} label={label} hint={hint} error={error} hideLabel={hideLabel} className={className}>
      <textarea
        {...rest}
        id={fieldId}
        rows={rows}
        className={['field__textarea', `field__textarea--${size}`, bare ? 'field__textarea--bare' : ''].filter(Boolean).join(' ')}
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint ? `${fieldId}-msg` : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
    </FieldFrame>
  );
}

export type SelectProps = CommonProps &
  Omit<SelectHTMLAttributes<HTMLSelectElement>, 'value' | 'onChange' | 'size' | 'className'> & {
    options: { value: string; label: string; disabled?: boolean }[];
  };

export function Select({ label, value, onChange, hint, error, hideLabel, size = 'md', className, options, id, ...rest }: SelectProps) {
  const ownId = useId();
  const fieldId = id ?? ownId;
  return (
    <FieldFrame id={fieldId} label={label} hint={hint} error={error} hideLabel={hideLabel} className={className}>
      <div className={['field__control', 'field__control--select', `field__control--${size}`].join(' ')}>
        <select
          {...rest}
          id={fieldId}
          className="field__select"
          value={value}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || hint ? `${fieldId}-msg` : undefined}
          onChange={(event) => onChange(event.target.value)}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value} disabled={option.disabled}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDown className="field__chevron" size={14} strokeWidth={2} aria-hidden />
      </div>
    </FieldFrame>
  );
}
