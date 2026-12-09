import { Fragment, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import './DataTable.css';

export interface DataTableColumn<T> {
  key: string;
  header: ReactNode;
  width?: number | string;
  align?: 'left' | 'right' | 'center';
  render: (row: T) => ReactNode;
}

export interface DataTableProps<T> {
  /** The table's accessible caption (kept for assistive technology). */
  caption: string;
  columns: DataTableColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  selectedKey?: string | null;
  expandedKey?: string | null;
  renderExpanded?: (row: T) => ReactNode;
  /** Shown in place of the rows when there are none. */
  empty?: ReactNode;
  /** Mutes a row, such as a switched-off Extension. */
  rowMuted?: (row: T) => boolean;
  density?: 'md' | 'compact';
  className?: string;
}

const INTERACTIVE = 'button, a, input, select, textarea, label, [role="switch"], [role="checkbox"]';

export function DataTable<T>({
  caption,
  columns,
  rows,
  rowKey,
  onRowClick,
  selectedKey,
  expandedKey,
  renderExpanded,
  empty,
  rowMuted,
  density = 'md',
  className,
}: DataTableProps<T>) {
  const clickable = Boolean(onRowClick);

  const handleClick = (event: MouseEvent<HTMLTableRowElement>, row: T) => {
    const target = event.target as HTMLElement;
    const inner = target.closest(INTERACTIVE);
    if (inner && inner !== event.currentTarget) return;
    onRowClick?.(row);
  };

  const handleKey = (event: KeyboardEvent<HTMLTableRowElement>, row: T) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onRowClick?.(row);
    }
  };

  return (
    <div className={['data-table', `data-table--${density}`, className ?? ''].filter(Boolean).join(' ')}>
      <table>
        <caption className="sr-only">{caption}</caption>
        <colgroup>
          {columns.map((column) => (
            <col key={column.key} style={column.width !== undefined ? { width: column.width } : undefined} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.key} scope="col" className={`align-${column.align ?? 'left'}`}>
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr className="data-table__empty-row">
              <td colSpan={columns.length}>{empty ?? <span className="tone-muted">Nothing here yet.</span>}</td>
            </tr>
          )}
          {rows.map((row) => {
            const key = rowKey(row);
            const selected = selectedKey === key;
            const expanded = expandedKey === key && Boolean(renderExpanded);
            return (
              <Fragment key={key}>
                <tr
                  data-row-key={key}
                  className={[
                    clickable ? 'is-clickable' : '',
                    selected ? 'is-selected' : '',
                    expanded ? 'is-expanded' : '',
                    rowMuted?.(row) ? 'is-muted' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  tabIndex={clickable ? 0 : undefined}
                  aria-selected={selectedKey !== undefined && clickable ? selected : undefined}
                  aria-expanded={renderExpanded && clickable ? expanded : undefined}
                  onClick={clickable ? (event) => handleClick(event, row) : undefined}
                  onKeyDown={clickable ? (event) => handleKey(event, row) : undefined}
                >
                  {columns.map((column) => (
                    <td key={column.key} className={`align-${column.align ?? 'left'}`}>
                      {column.render(row)}
                    </td>
                  ))}
                </tr>
                {expanded && (
                  <tr className="data-table__expanded">
                    <td colSpan={columns.length}>{renderExpanded!(row)}</td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
