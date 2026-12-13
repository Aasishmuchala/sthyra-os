import { Link, useLocation } from 'react-router';
import { ChevronRight } from 'lucide-react';
import { useGuard, useGuardQuery } from '../guard/react';
import './TopBar.css';

const SECTIONS: Record<string, string> = {
  projects: 'Projects',
  library: 'Library',
  workflows: 'Workflows',
  hub: 'Hub',
  settings: 'Settings',
  welcome: 'Set-up',
  kit: 'Component kit',
};

function Breadcrumb() {
  const { pathname } = useLocation();
  const parts = pathname.split('/').filter(Boolean);
  const section = parts[0] ?? 'projects';
  const projectId = section === 'projects' ? parts[1] : undefined;
  const project = useGuardQuery((g) => (projectId ? g.projects.get(projectId) : Promise.resolve(null)), [projectId], ['projects']);
  const sectionLabel = SECTIONS[section] ?? 'Sthyra OS';

  if (!projectId) {
    return (
      <nav className="topbar__crumbs" aria-label="Breadcrumb">
        <span className="topbar__crumb is-current" aria-current="page">
          {sectionLabel}
        </span>
      </nav>
    );
  }
  return (
    <nav className="topbar__crumbs" aria-label="Breadcrumb">
      <Link className="topbar__crumb" to="/projects">
        Projects
      </Link>
      <ChevronRight className="topbar__sep" size={13} strokeWidth={1.75} aria-hidden />
      <span className="topbar__crumb is-current" aria-current="page">
        {project.data?.name ?? (project.state === 'error' ? 'Unknown Project' : '')}
      </span>
    </nav>
  );
}

/** The top bar. The marker on the right is permanent while the Guard is not the real one: never hidden, truncated or dismissable. */
export function TopBar() {
  const settings = useGuardQuery((g) => g.settings.get(), [], ['settings']);
  const seat = settings.data?.seats.find((s) => s.current);
  const source = useGuard().source;
  const markerText =
    source === 'max' ? null : source === 'stand-in' ? 'Stand-in for 3ds Max · not connected to 3ds Max' : 'Sample data · not connected to 3ds Max';

  return (
    <header className="topbar">
      <Breadcrumb />
      <div className="topbar__right">
        {markerText && (
          <span className="topbar__marker" data-testid="sample-marker">
            <span className="topbar__marker-dot" aria-hidden />
            {markerText}
          </span>
        )}
        {seat && (
          <span className="topbar__seat">
            {seat.person.name} · {seat.workstation}
          </span>
        )}
      </div>
    </header>
  );
}
