import './Meter.css';

export interface MeterProps {
  value: number;
  max: number;
  /** Fraction (0 to 1) where a small tick is drawn, such as 0.8 for the cap warning. */
  markAt?: number;
  tone?: 'default' | 'ok' | 'warning' | 'danger';
  /** The accessible name. */
  label: string;
  /** Visible text for assistive technology, such as "$38.40 of $100.00". */
  valueText?: string;
  className?: string;
}

/** A thin bar for a measured amount, such as spend against a cap or memory in use. */
export function Meter({ value, max, markAt, tone = 'default', label, valueText, className }: MeterProps) {
  const fraction = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={valueText}
      className={['meter', `meter--${tone}`, className ?? ''].filter(Boolean).join(' ')}
    >
      <span className="meter__fill" style={{ width: `${fraction * 100}%` }} />
      {markAt !== undefined && <span className="meter__mark" style={{ left: `${markAt * 100}%` }} aria-hidden />}
    </div>
  );
}
