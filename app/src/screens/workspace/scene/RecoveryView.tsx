import type { Project } from '../../../guard/types';
import { RecoveryPanel } from './recovery/RecoveryPanel';

export function RecoveryView({ project }: { project: Project }) {
  return <RecoveryPanel project={project} />;
}
