import { useId, useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import './Panel.css';

export interface PanelProps {
  /** Shown in the label style. */
  title: ReactNode;
  count?: number;
  actions?: ReactNode;
  collapsible?: boolean;
  /** Controlled open state; leave out for uncontrolled. */
  open?: boolean;
  onToggle?: (open: boolean) => void;
  defaultOpen?: boolean;
  className?: string;
  children?: ReactNode;
}

/** A titled group inside a column or card: a label header and its content. */
export function Panel({ title, count, actions, collapsible = false, open, onToggle, defaultOpen = true, className, children }: PanelProps) {
  const [ownOpen, setOwnOpen] = useState(defaultOpen);
  const isOpen = collapsible ? (open ?? ownOpen) : true;
  const bodyId = useId();

  const toggle = () => {
    const next = !isOpen;
    if (open === undefined) setOwnOpen(next);
    onToggle?.(next);
  };

  const heading = (
    <>
      <span className="panel__title label">{title}</span>
      {count !== undefined && <span className="panel__count num">{count}</span>}
    </>
  );

  return (
    <section className={['panel', isOpen ? 'is-open' : 'is-closed', className ?? ''].filter(Boolean).join(' ')}>
      <header className="panel__header">
        {collapsible ? (
          <button type="button" className="panel__toggle" aria-expanded={isOpen} aria-controls={bodyId} onClick={toggle}>
            <ChevronRight className="panel__chevron" size={14} strokeWidth={2} aria-hidden />
            {heading}
          </button>
        ) : (
          <div className="panel__heading">{heading}</div>
        )}
        {actions && <div className="panel__actions">{actions}</div>}
      </header>
      {isOpen && (
        <div className="panel__body" id={bodyId}>
          {children}
        </div>
      )}
    </section>
  );
}
