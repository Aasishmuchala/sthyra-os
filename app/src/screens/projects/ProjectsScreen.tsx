// Projects: the studio's wall of work. Each card is one link into the Project's Chat; the render dominates.
// Archived Projects sit under "Archived", muted, each with "Bring back".

import { useId, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Archive, FileBox, FolderInput, FolderOpen, HardDrive, Plus } from 'lucide-react';
import type { Project } from '../../guard/types';
import { useGuardAction, useGuardQuery } from '../../guard/react';
import { spendStatus } from '../../guard/money';
import { formatUsd } from '../../lib/format';
import { Button, Card, EmptyState, Picture, Screen, SegmentedControl, SettingTag, Tag, When, useToast } from '../../components';
import { BringInSheet, NewProjectSheet } from './ProjectSheets';
import './ProjectsScreen.css';

function ProjectCard({ project }: { project: Project }) {
  const nameId = useId();
  const metaId = useId();
  const status = spendStatus(project.spendCents, project.capCents);
  const spendTone = status === 'at-cap' ? 'tone-danger' : status === 'warning' ? 'tone-warning' : '';
  return (
    <li className="project-grid__item" data-project-id={project.id}>
      <Link to={`/projects/${project.id}/chat`} className="project-card" aria-labelledby={nameId} aria-describedby={metaId}>
        <Card padding="none" interactive className="project-card__card">
          <Picture media={project.cover} ratio="16/9" placeholderLabel="No render yet" className="project-card__picture" />
          <div className="project-card__body">
            <div className="project-card__title-row">
              <h2 className="project-card__name" id={nameId}>
                {project.name}
              </h2>
              <SettingTag setting={project.setting} />
            </div>
            <div className="project-card__meta" id={metaId}>
              {project.folderState === 'offline' && (
                <p className="project-card__offline">
                  <HardDrive size={13} strokeWidth={1.75} aria-hidden />
                  A linked folder's drive is offline
                </p>
              )}
              <p className="project-card__scene">
                <FileBox size={13} strokeWidth={1.75} aria-hidden />
                <span className="sr-only">Attached Scene: </span>
                {project.attachedScene ? (
                  <span className="project-card__scene-name">{project.attachedScene.fileName}</span>
                ) : (
                  <span className="tone-muted">No scene attached</span>
                )}
              </p>
              <div className="project-card__foot">
                <p className="project-card__activity">
                  <span className="project-card__activity-text">{project.lastActivityText}</span>
                  <span className="project-card__sep" aria-hidden>
                    ·
                  </span>
                  <When iso={project.lastActivityAt} />
                </p>
                <p className={['project-card__spend', 'num', spendTone].filter(Boolean).join(' ')} data-spend-status={status}>
                  {formatUsd(project.spendCents)} of {formatUsd(project.capCents)}
                </p>
              </div>
            </div>
          </div>
        </Card>
      </Link>
    </li>
  );
}

/** An archived Project: muted, tagged, still openable, with "Bring back". */
function ArchivedCard({ project }: { project: Project }) {
  const toast = useToast();
  const nameId = useId();
  const restore = useGuardAction((g) => g.projects.restoreFromArchive(project.id));
  return (
    <li className="project-grid__item" data-project-id={project.id} data-archived>
      <Card padding="none" className="project-card__card project-card--archived">
        <Picture media={project.cover} ratio="16/9" placeholderLabel="No render yet" className="project-card__picture" />
        <div className="project-card__body">
          <div className="project-card__title-row">
            <h2 className="project-card__name" id={nameId}>
              <Link to={`/projects/${project.id}/chat`} className="project-card__name-link">
                {project.name}
              </Link>
            </h2>
            <Tag tone="warning" icon={Archive}>
              Archived
            </Tag>
          </div>
          <div className="project-card__meta">
            <p className="project-card__archived-line">
              Archived {project.archivedAt ? <When iso={project.archivedAt} /> : null}. Nothing can be asked of it until it is brought back.
            </p>
            <div className="project-card__foot">
              <span className="project-card__setting">
                <SettingTag setting={project.setting} />
              </span>
              <Button
                size="sm"
                pending={restore.pending}
                onClick={async () => {
                  const back = await restore.run();
                  if (back) toast.show(`${back.name} is back under Active.`, 'ok');
                  else toast.show(`${project.name} could not be brought back.`, 'danger');
                }}
              >
                Bring back
              </Button>
            </div>
          </div>
        </div>
      </Card>
    </li>
  );
}

type Show = 'active' | 'archived';

export function ProjectsScreen() {
  const projects = useGuardQuery((g) => g.projects.list(), [], ['projects']);
  const [sheet, setSheet] = useState<'new' | 'bring-in' | null>(null);
  const [params, setParams] = useSearchParams();
  const show: Show = params.get('show') === 'archived' ? 'archived' : 'active';
  const all = projects.data ?? [];
  const list = all.filter((p) => (show === 'archived' ? p.archived : !p.archived));
  const archivedCount = all.filter((p) => p.archived).length;

  const setShow = (value: Show) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value === 'archived') next.set('show', 'archived');
        else next.delete('show');
        return next;
      },
      { replace: true },
    );

  return (
    <Screen
      id="projects"
      title="Projects"
      state={projects.state}
      error={projects.error}
      actions={
        <>
          <Button variant="secondary" icon={FolderInput} onClick={() => setSheet('bring-in')}>
            Bring in an existing folder
          </Button>
          <Button variant="primary" icon={Plus} onClick={() => setSheet('new')}>
            New Project
          </Button>
        </>
      }
    >
      <div className="project-filter">
        <SegmentedControl<Show>
          label="Show"
          size="sm"
          options={[
            { value: 'active', label: 'Active' },
            { value: 'archived', label: archivedCount > 0 ? `Archived (${archivedCount})` : 'Archived' },
          ]}
          value={show}
          onChange={setShow}
        />
      </div>
      {list.length === 0 ? (
        show === 'archived' ? (
          <EmptyState
            icon={Archive}
            title="No archived Projects"
            text="A Project archived from its Delivery tab appears here, and can be brought back at any time."
          />
        ) : (
          <EmptyState
            icon={FolderOpen}
            title="No Projects yet"
            text="Start a new Project, or bring in a folder the studio already works from."
          />
        )
      ) : (
        <ul className="project-grid" aria-label={show === 'archived' ? 'Archived Projects' : 'Projects'}>
          {list.map((project) =>
            project.archived ? <ArchivedCard key={project.id} project={project} /> : <ProjectCard key={project.id} project={project} />,
          )}
        </ul>
      )}
      <NewProjectSheet open={sheet === 'new'} onClose={() => setSheet(null)} />
      <BringInSheet open={sheet === 'bring-in'} onClose={() => setSheet(null)} />
    </Screen>
  );
}
