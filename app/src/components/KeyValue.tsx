import type { ReactNode } from 'react';
import './KeyValue.css';

export interface KeyValueProps {
  rows: { label: ReactNode; value: ReactNode }[];
  /** 'stacked' puts each label above its value, for narrow columns. */
  layout?: 'columns' | 'stacked';
  className?: string;
}

export function KeyValue({ rows, layout = 'columns', className }: KeyValueProps) {
  return (
    <dl className={['kv', `kv--${layout}`, className ?? ''].filter(Boolean).join(' ')}>
      {rows.map((row, i) => (
        <div className="kv__row" key={i}>
          <dt className="kv__label">{row.label}</dt>
          <dd className="kv__value">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}
