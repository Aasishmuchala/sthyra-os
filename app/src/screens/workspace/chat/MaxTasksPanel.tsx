// The right column: the 3ds Max panel with the session and its Standing Approvals, the sample states, then the
// Tasks panel. The attach sheet (`max=attach`) is mounted by ChatTab, so it opens with this column collapsed too.

import type { Project } from '../../../guard/types';
import { MaxPanel } from './max/MaxPanel';
import { TasksPanel } from './max/TasksPanel';
import './max/max.css';

export function MaxTasksPanel({ project, onAttach }: { project: Project; onAttach: () => void }) {
  return (
    <div className="side-stack">
      <MaxPanel project={project} onAttach={onAttach} />
      <TasksPanel project={project} />
    </div>
  );
}
