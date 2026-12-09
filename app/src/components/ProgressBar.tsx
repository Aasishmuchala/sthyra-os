import './ProgressBar.css';

export interface ProgressBarProps {
  /** 0 to 1; null means indeterminate. */
  value: number | null;
  /** The accessible name. */
  label: string;
  tone?: 'default' | 'ok' | 'warning' | 'danger';
  /** Shows the percentage beside the bar. */
  showValue?: boolean;
  className?: string;
}

export function ProgressBar({ value, label, tone = 'default', showValue = false, className }: ProgressBarProps) {
  const percent = value === null ? null : Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <div className={['progress', `progress--${tone}`, percent === null ? 'is-indeterminate' : '', className ?? ''].filter(Boolean).join(' ')}>
      <div
        className="progress__track"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent ?? undefined}
      >
        <span className="progress__fill" style={percent === null ? undefined : { width: `${percent}%` }} />
      </div>
      {showValue && percent !== null && <span className="progress__value num">{percent}%</span>}
    </div>
  );
}
