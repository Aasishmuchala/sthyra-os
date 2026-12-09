import { createElement, isValidElement, type ReactElement } from 'react';
import type { LucideIcon } from 'lucide-react';

/** An icon is either a lucide-react component (Plus) or an element (<Plus />). */
export type IconLike = LucideIcon | ReactElement;

export function renderIcon(icon: IconLike | undefined, size: number, strokeWidth = 1.75): ReactElement | null {
  if (!icon) return null;
  if (isValidElement(icon)) return icon;
  return createElement(icon, { size, strokeWidth, 'aria-hidden': true, focusable: false });
}
