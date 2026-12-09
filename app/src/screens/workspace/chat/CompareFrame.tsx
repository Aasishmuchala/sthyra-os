// One frame with the before and after pictures stacked and clipped at a draggable divider.
// The divider is a slider: pointer drag (with pointer capture), Left and Right in steps of 5, Home and End.

import { useCallback, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { ChevronsLeftRight, ImageOff } from 'lucide-react';
import type { MediaRef } from '../../../guard/types';
import { Picture } from '../../../components';
import './CompareFrame.css';

const STEP = 5;

function clamp(n: number) {
  return Math.min(100, Math.max(0, Math.round(n)));
}

function Layer({ media, side }: { media: MediaRef | null; side: 'before' | 'after' }) {
  const label = side === 'before' ? 'Before · region render' : 'After · region render';
  if (media) return <Picture media={media} ratio="auto" placeholderLabel={label} className="compare__picture" />;
  return (
    <div className={`compare__placeholder compare__placeholder--${side}`} data-picture-state="placeholder">
      <ImageOff size={18} strokeWidth={1.5} aria-hidden />
      <span>{label}</span>
      <span className="compare__placeholder-note">No picture yet</span>
    </div>
  );
}

export function CompareFrame({ before, after }: { before: MediaRef | null; after: MediaRef | null }) {
  const [value, setValue] = useState(50);
  const [dragging, setDragging] = useState(false);
  const frameRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<HTMLDivElement>(null);

  const fromClientX = useCallback((clientX: number) => {
    const rect = frameRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    setValue(clamp(((clientX - rect.left) / rect.width) * 100));
  }, []);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
    handleRef.current?.focus({ preventScroll: true });
    fromClientX(event.clientX);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    fromClientX(event.clientX);
  };

  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    setDragging(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    let next: number | null = null;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') next = value - STEP;
    else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next = value + STEP;
    else if (event.key === 'PageDown') next = value - STEP * 4;
    else if (event.key === 'PageUp') next = value + STEP * 4;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = 100;
    if (next === null) return;
    event.preventDefault();
    setValue(clamp(next));
  };

  return (
    <div className="compare">
      <div
        ref={frameRef}
        className={['compare__frame', dragging ? 'is-dragging' : ''].filter(Boolean).join(' ')}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <div className="compare__layer compare__layer--before">
          <Layer media={before} side="before" />
        </div>
        <div className="compare__layer compare__layer--after" style={{ clipPath: `inset(0 0 0 ${value}%)` }}>
          <Layer media={after} side="after" />
        </div>
        <span className="compare__tag compare__tag--before" style={{ opacity: value < 12 ? 0 : 1 }}>
          Before
        </span>
        <span className="compare__tag compare__tag--after" style={{ opacity: value > 88 ? 0 : 1 }}>
          After
        </span>
        <div className="compare__divider" style={{ left: `${value}%` }}>
          <span className="compare__line" aria-hidden />
          <div
            ref={handleRef}
            className="compare__handle"
            role="slider"
            tabIndex={0}
            aria-label="Before and after divider"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={value}
            aria-valuetext={`${value}% before, ${100 - value}% after`}
            aria-orientation="horizontal"
            onKeyDown={onKeyDown}
          >
            <ChevronsLeftRight size={16} strokeWidth={2} aria-hidden />
          </div>
        </div>
      </div>
      <p className="compare__hint">Drag the divider, or focus it and use the arrow keys, Home and End.</p>
    </div>
  );
}
