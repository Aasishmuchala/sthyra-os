// Projects: the studio's wall of work. Each card is one link into the Project's Chat; the render dominates.

import { useId, useState } from 'react';
import { Link } from 'react-router';
import { FileBox, FolderInput, FolderOpen, Plus } from 'lucide-react';
import type { Project } from '../../guard/types';
import { useGuardQuery } from '../../guard/react';
import { spendStatus } from '../../guard/money';
import { formatUsd } from '../../lib/format';
import { Button, Card, EmptyState, Picture, Screen, SettingTag, When } from '../../components';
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

export function ProjectsScreen() {
  const projects = useGuardQuery((g) => g.projects.list(), [], ['projects']);
  const [sheet, setSheet] = useState<'new' | 'bring-in' | null>(null);
  const list = projects.data ?? [];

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
      {list.length === 0 ? (
        <EmptyState
          icon={FolderOpen}
          title="No Projects yet"
          text="Start a new Project, or bring in a folder the studio already works from."
        />
      ) : (
        <ul className="project-grid" aria-label="Projects">
          {list.map((project) => (
            <ProjectCard key={project.id} project={project} />
          ))}
        </ul>
      )}
      <NewProjectSheet open={sheet === 'new'} onClose={() => setSheet(null)} />
      <BringInSheet open={sheet === 'bring-in'} onClose={() => setSheet(null)} />
    </Screen>
  );
}
