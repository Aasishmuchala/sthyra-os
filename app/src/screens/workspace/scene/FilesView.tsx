import type { Project } from '../../../guard/types';
import { FilesPanel } from './files/FilesPanel';

/** Scene, Files: what the Attached Scene depends on, what is missing, and relinking as a Change. */
export function FilesView({ project }: { project: Project }) {
  return <FilesPanel project={project} />;
}
