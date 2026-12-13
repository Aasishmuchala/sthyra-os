import type { Project } from '../../../guard/types';
import { DrawingsPanel } from './drawings/DrawingsPanel';

/** Scene, Drawings: revised drawings compared with the Locked Set. Nothing here changes the scene. */
export function DrawingsView({ project }: { project: Project }) {
  return <DrawingsPanel project={project} />;
}
