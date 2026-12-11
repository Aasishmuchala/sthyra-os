// The end of the Project header's name row: Project settings, a linked folder whose drive is offline, and the
// archived notice with "Bring back". The settings sheet opens with ?project=settings on any Project tab.

import { useCallback, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router';
import { Settings2, TriangleAlert } from 'lucide-react';
import type { Project } from '../../guard/types';
import { useGuardAction, useGuardQuery } from '../../guard/react';
import { Button, Tag, When, useToast } from '../../components';
import { ProjectSettingsSheet } from './ProjectSettingsSheet';
import './ProjectSettings.css';

export function ProjectHeaderExtras({ project }: { project: Project }) {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const panel = params.get('project');
  const open = panel === 'settings';
  const folders = useGuardQuery((g) => g.projects.folders(project.id), [project.id], ['projects']);
  const restore = useGuardAction((g) => g.projects.restoreFromArchive(project.id));
  const offline = (folders.data ?? []).filter((f) => f.state === 'drive-offline');

  const setPanel = useCallback(
    (value: string | null) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (value) next.set('project', value);
          else next.delete('project');
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );
  const close = useCallback(() => setPanel(null), [setPanel]);

  // ?project= names something this header does not open: say so once and remove it.
  const reported = useRef<string | null>(null);
  useEffect(() => {
    if (panel === null || open) {
      reported.current = null;
      return;
    }
    if (reported.current === panel) return;
    reported.current = panel;
    toast.show('That is not a Project panel. Project settings opens with project=settings.', 'danger');
    close();
  }, [panel, open, toast, close]);

  const bringBack = async () => {
    const back = await restore.run();
    if (back) toast.show(`${back.name} is back. Work can be asked of it again.`, 'ok');
    else toast.show(`${project.name} could not be brought back.`, 'danger');
  };

  return (
    <>
      <div className="project-extras">
        <Button
          size="sm"
          variant="ghost"
          icon={Settings2}
          aria-label="Project settings"
          title="Project settings"
          className="project-extras__settings"
          onClick={() => setPanel('settings')}
        >
          Project settings
        </Button>
        {offline.length > 0 && (
          <span className="project-extras__offline" data-testid="folder-offline">
            <TriangleAlert size={14} strokeWidth={1.75} aria-hidden />
            <span className="project-extras__text" title={offline.map((f) => f.path).join(', ')}>
              Drive offline: {offline.map((f) => f.label).join(', ')}
            </span>
          </span>
        )}
        {project.archived && (
          <span className="project-extras__archived" data-testid="archived-notice">
            <Tag tone="warning">Archived</Tag>
            <span className="project-extras__text">
              Archived <When iso={project.archivedAt ?? project.lastActivityAt} />. Bring it back to work in it.
            </span>
            <Button size="sm" pending={restore.pending} onClick={bringBack}>
              Bring back
            </Button>
          </span>
        )}
      </div>
      {open && <ProjectSettingsSheet project={project} onClose={close} />}
    </>
  );
}
