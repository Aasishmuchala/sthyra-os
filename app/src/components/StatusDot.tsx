import type { ReactNode } from 'react';
import './StatusDot.css';

export interface StatusDotProps {
  tone: 'ok' | 'warning' | 'danger' | 'neutral' | 'accent' | 'busy';
  /** Visible text beside the dot. */
  label: ReactNode;
  className?: string;
}

export function StatusDot({ tone, label, className }: StatusDotProps) {
  return (
    <span className={['status-dot', `status-dot--${tone}`, className ?? ''].filter(Boolean).join(' ')} data-tone={tone}>
      <span className="status-dot__dot" aria-hidden />
      <span className="status-dot__label">{label}</span>
    </span>
  );
}
