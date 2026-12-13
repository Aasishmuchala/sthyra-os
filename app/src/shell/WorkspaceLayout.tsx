import { Link, NavLink, Outlet, useOutletContext, useParams } from 'react-router';
import { FileBox, FolderSearch } from 'lucide-react';
import type { Project } from '../guard/types';
import { useGuardQuery } from '../guard/react';
import { formatUsd } from '../lib/format';
import { ProjectHeaderExtras } from '../screens/projects/ProjectHeaderExtras';
import { EmptyState, Meter, Notice, Screen, SettingTag, Skeleton } from '../components';
import './WorkspaceLayout.css';

const TABS = [
  { to: 'chat', label: 'Chat' },
  { to: 'scene', label: 'Scene' },
  { to: 'shots', label: 'Shots' },
  { to: 'pictures', label: 'Pictures' },
  { to: 'film', label: 'Film' },
  { to: 'render', label: 'Render' },
  { to: 'delivery', label: 'Delivery' },
  { to: 'history', label: 'History' },
  { to: 'rules', label: 'Rules' },
];

export const NDA_NOTICE =
  'NDA Project. Only text about the scene leaves the studio. Pictures are withheld from the AI, and outside Connectors are unavailable.';

interface WorkspaceContext {
  project: Project;
}

/** The Project a workspace tab belongs to. Only valid inside WorkspaceLayout. */
export function useProject(): Project {
  return useOutletContext<WorkspaceContext>().project;
}

function SpendLine({ projectId }: { projectId: string }) {
  const spend = useGuardQuery((g) => g.projects.spend(projectId), [projectId], ['projects', 'settings']);
  if (!spend.data) return <Skeleton lines={1} className="workspace__spend-skeleton" />;
  const { spendCents, capCents, status, percent } = spend.data;
  const tone = status === 'at-cap' ? 'danger' : status === 'warning' ? 'warning' : 'default';
  return (
    <div className="workspace__spend">
      <div className="workspace__spend-text">
        <span className="num">
          {formatUsd(spendCents)} of {formatUsd(capCents)} this month
        </span>
        {status === 'warning' && <span className="tone-warning">{percent}% of the monthly cap</span>}
        {status === 'at-cap' && <span className="tone-danger">Monthly cap reached</span>}
      </div>
      <Meter
        className="workspace__meter"
        value={spendCents}
        max={capCents}
        markAt={0.8}
        tone={tone}
        label="Spend this month"
        valueText={`${formatUsd(spendCents)} of ${formatUsd(capCents)}`}
      />
    </div>
  );
}

/** Loads the Project by :projectId and frames its tabs. */
export function WorkspaceLayout() {
  const { projectId = '' } = useParams();
  const project = useGuardQuery((g) => g.projects.get(projectId), [projectId], ['projects']);

  if (project.state === 'error' && project.error?.code === 'not-found') {
    return (
      <Screen id="not-found" state="ready">
        <EmptyState
          icon={FolderSearch}
          title="There is no Project with this address"
          text="It may have been renamed, or the link is from another studio."
          action={
            <Link className="text-link" to="/projects">
              Back to Projects
            </Link>
          }
        />
      </Screen>
    );
  }

  if (project.state === 'error') {
    return <Screen id="workspace" state="error" error={project.error} />;
  }

  const data = project.data;
  if (!data || data.id !== projectId) {
    return (
      <div className="workspace workspace--loading" aria-busy="true">
        <div className="workspace__header">
          <Skeleton lines={2} />
        </div>
      </div>
    );
  }

  return (
    <div className="workspace">
      <div className="workspace__header">
        <div className="workspace__top">
          <div className="workspace__identity">
            <div className="workspace__name-row">
              <h1 className="workspace__name">{data.name}</h1>
              <SettingTag setting={data.setting} />
              <ProjectHeaderExtras project={data} />
            </div>
            <div className="workspace__scene">
              <FileBox size={14} strokeWidth={1.75} aria-hidden />
              {data.attachedScene ? (
                <span className="workspace__scene-name">{data.attachedScene.fileName}</span>
              ) : (
                <span className="tone-muted">No Attached Scene</span>
              )}
            </div>
          </div>
          <SpendLine projectId={data.id} />
        </div>
        <nav className="workspace__tabs" aria-label="Project tabs">
          {TABS.map((tab) => (
            <NavLink
              key={tab.to}
              to={tab.to}
              className={({ isActive }) => ['workspace__tab', isActive ? 'is-active' : ''].filter(Boolean).join(' ')}
            >
              {tab.label}
            </NavLink>
          ))}
        </nav>
      </div>
      {data.setting === 'nda' && (
        <div className="workspace__notice">
          <Notice tone="info" testId="nda-notice">
            {NDA_NOTICE}
          </Notice>
        </div>
      )}
      <div className="workspace__body">
        <Outlet context={{ project: data } satisfies WorkspaceContext} />
      </div>
    </div>
  );
}
