import type { Project } from '../../../guard/types';
import { SetAsidePanel } from './set-aside/SetAsidePanel';

export function SetAsideView({ project }: { project: Project }) {
  return <SetAsidePanel project={project} />;
}
