import { useSearchParams } from 'react-router';
import { Screen, SegmentedControl } from '../../../components';
import { useProject } from '../../../shell/WorkspaceLayout';
import { HealthView } from './HealthView';
import { FilesView } from './FilesView';
import { VersionsView } from './VersionsView';
import { RecoveryView } from './RecoveryView';
import { SetAsideView } from './SetAsideView';
import { DrawingsView } from './DrawingsView';
import './SceneTab.css';

type SceneView = 'health' | 'files' | 'versions' | 'recovery' | 'set-aside' | 'drawings';

const VIEW_OPTIONS: { value: SceneView; label: string }[] = [
  { value: 'health', label: 'Health' },
  { value: 'files', label: 'Files' },
  { value: 'versions', label: 'Versions' },
  { value: 'recovery', label: 'Recovery Points' },
  { value: 'set-aside', label: 'Set Aside' },
  { value: 'drawings', label: 'Drawings' },
];

const VIEWS = new Set<string>(VIEW_OPTIONS.map((o) => o.value));

/** The Scene tab: the Attached Scene seen through six views, held in ?view=. */
export function SceneTab() {
  const project = useProject();
  const [params, setParams] = useSearchParams();
  const viewParam = params.get('view');
  const view: SceneView = viewParam && VIEWS.has(viewParam) ? (viewParam as SceneView) : 'health';

  const setView = (next: SceneView) => {
    setParams(
      (prev) => {
        // A view's own parameters (check, from and to, restore) belong to that view and are dropped.
        const out = new URLSearchParams();
        const sheet = prev.get('project');
        if (sheet !== null) out.set('project', sheet);
        if (next === 'health') out.delete('view');
        else out.set('view', next);
        return out;
      },
      { replace: true },
    );
  };

  return (
    <Screen id="scene" state="ready" className="scene-tab">
      <div className="scene-tab__views">
        <SegmentedControl label="Scene view" options={VIEW_OPTIONS} value={view} onChange={setView} />
      </div>
      {view === 'health' && <HealthView project={project} />}
      {view === 'files' && <FilesView project={project} />}
      {view === 'versions' && <VersionsView project={project} />}
      {view === 'recovery' && <RecoveryView project={project} />}
      {view === 'set-aside' && <SetAsideView project={project} />}
      {view === 'drawings' && <DrawingsView project={project} />}
    </Screen>
  );
}
