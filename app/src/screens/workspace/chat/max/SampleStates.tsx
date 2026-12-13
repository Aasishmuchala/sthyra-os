// "Sample states": switches that put 3ds Max into the states a person meets when something is wrong, so they can be
// seen without the workstation. Shown only when the Guard offers `demo` (the sample Guard does; the real one never).

import type { MaxInstanceState, MaxStatus, Project } from '../../../../guard/types';
import { useGuard, useGuardAction } from '../../../../guard/react';
import { NO_SCENE_SENTENCE, maxConnectionLabels } from '../../../../guard/labels';
import { Panel, SampleTag, SegmentedControl, Switch } from '../../../../components';

const STATES: MaxInstanceState[] = ['connected', 'busy', 'dialog-waiting', 'not-responding'];

export function SampleStates({ project, status }: { project: Project; status: MaxStatus | undefined }) {
  const guard = useGuard();
  const setConnection = useGuardAction((g, state: MaxInstanceState) => g.demo!.setMaxConnection(project.id, state));
  const setRunning = useGuardAction((g, running: boolean) => g.demo!.setMaxRunning(running));
  const setLock = useGuardAction((g, on: boolean) => g.demo!.setSceneLock(project.id, on));
  if (!guard.demo) return null;

  const s = status?.projectId === project.id ? status : undefined;
  const running = s?.maxRunning ?? true;
  const attached = s?.instances.find((i) => i.attachedToProjectId === project.id);
  const connectionReason = !s
    ? null
    : !s.maxRunning
      ? '3ds Max is not running.'
      : !attached
        ? NO_SCENE_SENTENCE
        : null;
  const error = setConnection.error ?? setRunning.error ?? setLock.error;

  return (
    <Panel title="Sample states" actions={<SampleTag />} collapsible defaultOpen={false} className="side-panel sample-states">
      <div className="sample-states__body" data-testid="sample-states">
        <p className="max-panel__muted">These switches exist only on sample data.</p>
        <SegmentedControl<MaxInstanceState>
          label="3ds Max connection"
          showLabel
          size="sm"
          options={STATES.map((value) => ({ value, label: maxConnectionLabels[value] }))}
          value={attached?.state ?? 'connected'}
          onChange={(value) => setConnection.run(value)}
          disabled={Boolean(connectionReason) || setConnection.pending}
        />
        {connectionReason && <p className="max-panel__muted">{connectionReason}</p>}
        <Switch label="3ds Max running" checked={running} onChange={(next) => setRunning.run(next)} pending={setRunning.pending} />
        <Switch
          label="Another Seat has this scene open"
          checked={Boolean(s?.sceneLock)}
          onChange={(next) => setLock.run(next)}
          pending={setLock.pending}
          disabledReason={s && !s.attachedScene ? NO_SCENE_SENTENCE : null}
        />
        {error && <p className="tone-danger max-panel__small">{error.message}</p>}
      </div>
    </Panel>
  );
}
