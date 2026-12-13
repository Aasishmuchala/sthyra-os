import { Check } from 'lucide-react';
import './Steps.css';

export interface StepsProps {
  /** The accessible name of the list. */
  label: string;
  steps: { id: string; label: string }[];
  /** The id of the current step. Earlier ones are marked done. */
  current: string;
  className?: string;
}

/** An ordered list of step names with one current. Earlier steps are marked done. */
export function Steps({ label, steps, current, className }: StepsProps) {
  const currentIndex = steps.findIndex((step) => step.id === current);
  return (
    <ol className={['steps', className ?? ''].filter(Boolean).join(' ')} aria-label={label}>
      {steps.map((step, index) => {
        const done = currentIndex >= 0 && index < currentIndex;
        const isCurrent = index === currentIndex;
        return (
          <li
            key={step.id}
            className={['steps__item', done ? 'is-done' : '', isCurrent ? 'is-current' : ''].filter(Boolean).join(' ')}
            aria-current={isCurrent ? 'step' : undefined}
            data-done={done || undefined}
          >
            <span className="steps__mark" aria-hidden>
              {done ? <Check size={12} strokeWidth={2} /> : index + 1}
            </span>
            <span>{step.label}</span>
            {done && <span className="sr-only"> (done)</span>}
          </li>
        );
      })}
    </ol>
  );
}
