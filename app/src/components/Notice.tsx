import type { ReactNode } from 'react';
import { Info, OctagonAlert, TriangleAlert } from 'lucide-react';
import './Notice.css';

export interface NoticeProps {
  tone: 'info' | 'warning' | 'danger';
  title?: ReactNode;
  /** Sets data-testid. */
  testId?: string;
  /** Optional controls at the right end. */
  actions?: ReactNode;
  className?: string;
  children?: ReactNode;
}

const icons = { info: Info, warning: TriangleAlert, danger: OctagonAlert };

/** A quiet block of information. Colour sits only in the icon and the title. */
export function Notice({ tone, title, testId, actions, className, children }: NoticeProps) {
  const Icon = icons[tone];
  return (
    <div className={['notice', `notice--${tone}`, className ?? ''].filter(Boolean).join(' ')} data-testid={testId} data-tone={tone}>
      <Icon className="notice__icon" size={16} strokeWidth={1.75} aria-hidden />
      <div className="notice__content">
        {title && <p className="notice__title">{title}</p>}
        {children && <div className="notice__text">{children}</div>}
      </div>
      {actions && <div className="notice__actions">{actions}</div>}
    </div>
  );
}
