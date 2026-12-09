import type { ReactNode } from 'react';
import './SectionLabel.css';

export interface SectionLabelProps {
  children: ReactNode;
  /** The heading level it renders as. Default h2. */
  as?: 'h2' | 'h3' | 'h4' | 'div';
  /** Optional quiet text or controls at the right end. */
  aside?: ReactNode;
  id?: string;
}

/** The label that opens a section: 11 px Manrope uppercase over a hairline. */
export function SectionLabel({ children, as: Tag = 'h2', aside, id }: SectionLabelProps) {
  return (
    <div className="section-label">
      <Tag className="section-label__text label" id={id}>
        {children}
      </Tag>
      {aside && <div className="section-label__aside">{aside}</div>}
    </div>
  );
}
