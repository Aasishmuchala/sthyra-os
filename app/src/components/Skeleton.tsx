import './Skeleton.css';

export interface SkeletonProps {
  /** Number of text lines. Default 3. Ignored when height is set. */
  lines?: number;
  /** Draws one block of this height instead of lines. */
  height?: number | string;
  className?: string;
}

/** A quiet placeholder while data loads. */
export function Skeleton({ lines = 3, height, className }: SkeletonProps) {
  if (height !== undefined) {
    return (
      <div
        className={['skeleton', 'skeleton--block', className ?? ''].filter(Boolean).join(' ')}
        style={{ height: typeof height === 'number' ? `${height}px` : height }}
        aria-hidden
      />
    );
  }
  return (
    <div className={['skeleton-lines', className ?? ''].filter(Boolean).join(' ')} aria-hidden>
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} className="skeleton skeleton--line" style={{ width: i === lines - 1 && lines > 1 ? '58%' : '100%' }} />
      ))}
    </div>
  );
}
