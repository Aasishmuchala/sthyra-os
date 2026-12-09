import type { ReactNode } from 'react';
import { Inbox } from 'lucide-react';
import { renderIcon, type IconLike } from './icon';
import './EmptyState.css';

export interface EmptyStateProps {
  title: ReactNode;
  text?: ReactNode;
  action?: ReactNode;
  icon?: IconLike;
  size?: 'md' | 'sm';
  className?: string;
}

export function EmptyState({ title, text, action, icon = Inbox, size = 'md', className }: EmptyStateProps) {
  return (
    <div className={['empty-state', `empty-state--${size}`, className ?? ''].filter(Boolean).join(' ')}>
      <span className="empty-state__icon">{renderIcon(icon, size === 'sm' ? 16 : 20, 1.5)}</span>
      <p className="empty-state__title">{title}</p>
      {text && <p className="empty-state__text">{text}</p>}
      {action && <div className="empty-state__action">{action}</div>}
    </div>
  );
}
