import { useRef, type KeyboardEvent } from 'react';
import './SegmentedControl.css';

export interface SegmentedControlProps<V extends string> {
  /** The accessible name of the group. */
  label: string;
  options: { value: V; label: string }[];
  value: V;
  onChange: (value: V) => void;
  /** Shows the label in the label style before the control. */
  showLabel?: boolean;
  size?: 'md' | 'sm';
  disabled?: boolean;
}

/** A radio group drawn as joined segments. Arrow keys move between options. */
export function SegmentedControl<V extends string>({
  label,
  options,
  value,
  onChange,
  showLabel = false,
  size = 'md',
  disabled = false,
}: SegmentedControlProps<V>) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = (index + step + options.length) % options.length;
    onChange(options[next].value);
    refs.current[next]?.focus();
  };

  return (
    <div className={['segmented-wrap', `segmented-wrap--${size}`].join(' ')}>
      {showLabel && <span className="label segmented-wrap__label">{label}</span>}
      <div className="segmented" role="radiogroup" aria-label={label} aria-disabled={disabled || undefined}>
        {options.map((option, index) => {
          const checked = option.value === value;
          return (
            <button
              key={option.value}
              ref={(el) => {
                refs.current[index] = el;
              }}
              type="button"
              role="radio"
              aria-checked={checked}
              tabIndex={checked || (!options.some((o) => o.value === value) && index === 0) ? 0 : -1}
              disabled={disabled}
              className={['segmented__option', checked ? 'is-checked' : ''].filter(Boolean).join(' ')}
              onClick={() => onChange(option.value)}
              onKeyDown={(event) => onKeyDown(event, index)}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
