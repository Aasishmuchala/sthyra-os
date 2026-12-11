import { NavLink } from 'react-router';
import { Blocks, FolderKanban, LibraryBig, Settings, Workflow, type LucideIcon } from 'lucide-react';
import { useGuardQuery } from '../guard/react';
import './Sidebar.css';

const ITEMS: { to: string; label: string; icon: LucideIcon }[] = [
  { to: '/projects', label: 'Projects', icon: FolderKanban },
  { to: '/library', label: 'Library', icon: LibraryBig },
  { to: '/workflows', label: 'Workflows', icon: Workflow },
  { to: '/hub', label: 'Hub', icon: Blocks },
  { to: '/settings', label: 'Settings', icon: Settings },
];

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

export function Sidebar() {
  const settings = useGuardQuery((g) => g.settings.get(), [], ['settings']);
  const seat = settings.data?.seats.find((s) => s.current);

  return (
    <nav className="sidebar" aria-label="Sthyra OS">
      <div className="sidebar__wordmark label">Sthyra OS</div>
      <ul className="sidebar__items">
        {ITEMS.map(({ to, label, icon: Icon }) => (
          <li key={to}>
            <NavLink to={to} className={({ isActive }) => ['sidebar__item', isActive ? 'is-active' : ''].filter(Boolean).join(' ')}>
              <Icon className="sidebar__icon" size={20} strokeWidth={1.5} aria-hidden />
              <span className="sidebar__label">{label}</span>
            </NavLink>
          </li>
        ))}
      </ul>
      <div className="sidebar__seat">
        {seat && (
          <span className="sidebar__avatar" title={`${seat.person.name} · ${seat.workstation}`}>
            <span aria-hidden>{initials(seat.person.name)}</span>
            <span className="sr-only">
              Seat: {seat.person.name} on {seat.workstation}
            </span>
          </span>
        )}
      </div>
    </nav>
  );
}
