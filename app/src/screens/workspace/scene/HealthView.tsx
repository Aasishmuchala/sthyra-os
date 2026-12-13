import type { Project } from '../../../guard/types';
import { HealthPanel } from './health/HealthPanel';

/** Scene, Health: scene health, pre-render and studio standards checks (?check=). */
export function HealthView({ project }: { project: Project }) {
  return <HealthPanel project={project} />;
}
