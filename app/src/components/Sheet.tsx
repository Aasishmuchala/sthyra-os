import { useEffect, useId, useRef, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { IconButton } from './IconButton';
import './Sheet.css';

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  /** The dialog's accessible name. */
  title: ReactNode;
  /** Small label-style text above the title. */
  label?: ReactNode;
  side?: 'right' | 'center';
  width?: number | string;
  footer?: ReactNode;
  /** Sets data-sheet, for tests and deep links. */
  dataSheet?: string;
  /** When false there is no Close button, Escape does nothing and the scrim does not close it. */
  dismissable?: boolean;
  /** Replaces the standard header entirely (the title still names the dialog). */
  header?: ReactNode;
  className?: string;
  children?: ReactNode;
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

/** Open sheets, topmost last. Only the topmost handles Escape and Tab. */
const stack: symbol[] = [];

/**
 * A side or centred sheet: role="dialog", aria-modal, a focus trap, Escape to close,
 * and focus returned to the opener on close.
 */
export function Sheet({
  open,
  onClose,
  title,
  label,
  side = 'right',
  width,
  footer,
  dataSheet,
  dismissable = true,
  header,
  className,
  children,
}: SheetProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const dismissableRef = useRef(dismissable);
  dismissableRef.current = dismissable;

  useEffect(() => {
    if (!open) return undefined;
    const token = Symbol('sheet');
    stack.push(token);
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const panel = panelRef.current;

    const focusFirst = () => {
      if (!panel) return;
      const autofocus = panel.querySelector<HTMLElement>('[data-autofocus]');
      const body = panel.querySelector<HTMLElement>('.sheet__body');
      const first = autofocus ?? body?.querySelector<HTMLElement>(FOCUSABLE) ?? panel.querySelector<HTMLElement>(FOCUSABLE);
      (first ?? panel).focus({ preventScroll: true });
    };
    focusFirst();

    const onKeyDown = (event: KeyboardEvent) => {
      if (stack[stack.length - 1] !== token || !panel) return;
      if (event.key === 'Escape') {
        if (dismissableRef.current) {
          event.stopPropagation();
          onCloseRef.current();
        }
        return;
      }
      if (event.key !== 'Tab') return;
      const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true',
      );
      if (items.length === 0) {
        event.preventDefault();
        panel.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !panel.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !panel.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);

    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      const index = stack.indexOf(token);
      if (index >= 0) stack.splice(index, 1);
      if (opener && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open]);

  if (!open) return null;

  const style: CSSProperties = {};
  if (width !== undefined) style.width = typeof width === 'number' ? `${width}px` : width;

  return createPortal(
    <div className={`sheet-layer sheet-layer--${side}`}>
      <div
        className="sheet-scrim"
        aria-hidden
        onMouseDown={() => {
          if (dismissable) onClose();
        }}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-sheet={dataSheet}
        className={['sheet', `sheet--${side}`, className ?? ''].filter(Boolean).join(' ')}
        style={style}
      >
        {header ? (
          <>
            <span id={titleId} className="sr-only">
              {title}
            </span>
            <div className="sheet__custom-header">
              {header}
              {dismissable && <IconButton className="sheet__close" label="Close" icon={X} onClick={onClose} />}
            </div>
          </>
        ) : (
          <header className="sheet__header">
            <div className="sheet__titles">
              {label && <div className="sheet__label label">{label}</div>}
              <h2 className="sheet__title" id={titleId}>
                {title}
              </h2>
            </div>
            {dismissable && <IconButton className="sheet__close" label="Close" icon={X} onClick={onClose} />}
          </header>
        )}
        <div className="sheet__body">{children}</div>
        {footer && <footer className="sheet__footer">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}
