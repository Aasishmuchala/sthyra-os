// One frame with the before and after pictures stacked and clipped at a draggable divider.
// The divider is a slider: pointer drag (with pointer capture), Left and Right in steps of 5, Home and End.
// Each side is named by `labels` (Before and After by default); `subject` says what an empty side would show.

import { useCallback, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { ChevronsLeftRight, ImageOff } from 'lucide-react';
import type { MediaRef } from '../guard/types';
import { Picture } from './Picture';
import './CompareFrame.css';

const STEP = 5;

/** The default side names read in lower case inside a sentence; any other name is kept as given. */
const inSentence = (name: string) => (name === 'Before' || name === 'After' ? name.toLowerCase() : name);

function clamp(n: number) {
  return Math.min(100, Math.max(0, Math.round(n)));
}

function Layer({ media, side, name, subject }: { media: MediaRef | null; side: 'before' | 'after'; name: string; subject: string | null }) {
  const label = subject ? `${name} · ${subject}` : name;
  if (media) return <Picture media={media} ratio="auto" placeholderLabel={label} className="compare__picture" />;
  return (
    <div className={`compare__placeholder compare__placeholder--${side}`} data-picture-state="placeholder">
      <ImageOff size={18} strokeWidth={1.5} aria-hidden />
      <span>{label}</span>
      <span className="compare__placeholder-note">No picture yet</span>
    </div>
  );
}

export function CompareFrame({
  before,
  after,
  labels = ['Before', 'After'],
  subject = 'region render',
}: {
  before: MediaRef | null;
  after: MediaRef | null;
  /** The names of the left and right sides. */
  labels?: [string, string];
  /** What each side is, for an empty side's placeholder; null for none. */
  subject?: string | null;
}) {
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
          <Layer media={before} side="before" name={labels[0]} subject={subject} />
        </div>
        <div className="compare__layer compare__layer--after" style={{ clipPath: `inset(0 0 0 ${value}%)` }}>
          <Layer media={after} side="after" name={labels[1]} subject={subject} />
        </div>
        <span className="compare__tag compare__tag--before" style={{ opacity: value < 12 ? 0 : 1 }}>
          {labels[0]}
        </span>
        <span className="compare__tag compare__tag--after" style={{ opacity: value > 88 ? 0 : 1 }}>
          {labels[1]}
        </span>
        <div className="compare__divider" style={{ left: `${value}%` }}>
          <span className="compare__line" aria-hidden />
          <div
            ref={handleRef}
            className="compare__handle"
            role="slider"
            tabIndex={0}
            aria-label={`${labels[0]} and ${inSentence(labels[1])} divider`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={value}
            aria-valuetext={`${value}% ${inSentence(labels[0])}, ${100 - value}% ${inSentence(labels[1])}`}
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
