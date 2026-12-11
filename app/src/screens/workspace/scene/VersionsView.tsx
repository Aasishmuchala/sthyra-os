import type { Project } from '../../../guard/types';
import { VersionsPanel } from './versions/VersionsPanel';

export function VersionsView({ project }: { project: Project }) {
  return <VersionsPanel project={project} />;
}
