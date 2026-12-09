import { useId } from 'react';
import { Search, X } from 'lucide-react';
import './SearchField.css';

export interface SearchFieldProps {
  /** The accessible name. */
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  autoFocus?: boolean;
}

export function SearchField({ label, value, onChange, placeholder, className, autoFocus }: SearchFieldProps) {
  const id = useId();
  return (
    <div className={['search-field', className ?? ''].filter(Boolean).join(' ')}>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Search className="search-field__icon" size={15} strokeWidth={1.75} aria-hidden />
      <input
        id={id}
        type="search"
        role="searchbox"
        className="search-field__input"
        value={value}
        placeholder={placeholder ?? label}
        autoFocus={autoFocus}
        spellCheck={false}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && value) {
            event.stopPropagation();
            onChange('');
          }
        }}
      />
      {value && (
        <button type="button" className="search-field__clear" aria-label="Clear search" title="Clear search" onClick={() => onChange('')}>
          <X size={14} strokeWidth={2} aria-hidden />
        </button>
      )}
    </div>
  );
}
