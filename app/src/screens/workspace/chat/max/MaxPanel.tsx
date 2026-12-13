// The 3ds Max panel: the Attached Scene and its connection, what the person can do in each state, the session
// and its Standing Approvals. Sthyra OS waits and never interrupts 3ds Max; each state says so in one line.

import { Link } from 'react-router';
import { FileBox, Monitor, MonitorUp } from 'lucide-react';
import type { MaxStatus, Project, Session } from '../../../../guard/types';
import { useGuardAction, useGuardQuery, type GuardQuery } from '../../../../guard/react';
import { archivedReason, archivedSentence, maxConnectionLabels, maxNotFreeSentences } from '../../../../guard/labels';
import { formatCount } from '../../../../lib/format';
import { Button, Notice, Panel, QueryBoundary, SampleTag, Skeleton, StatusDot, useToast } from '../../../../components';
import { recoveryPointAddress } from './addresses';
import { SessionBlock } from './SessionBlock';
import { SampleStates } from './SampleStates';

const MAX_NAMES = 5;

/** Keeps a query's data only while it belongs to this Project (the previous Project's answer can linger). */
function forProject<T extends { projectId: string }>(query: GuardQuery<T>, projectId: string): GuardQuery<T> {
  return query.data && query.data.projectId !== projectId ? { ...query, data: undefined, state: 'loading' } : query;
}

/** Opens the Attached Scene's file in a new 3ds Max window. It attaches nothing. */
function OpenInMax({ project, fileName }: { project: Project; fileName: string }) {
  const toast = useToast();
  const items = useGuardQuery((g) => g.explorer.list(project.id), [project.id], ['explorer']);
  const launch = useGuardAction((g, itemId: string) => g.max.launch(project.id, itemId));
  const item = items.data?.find((i) => i.projectId === project.id && i.section === 'scenes' && i.name === fileName);

  const open = async () => {
    if (!item) return;
    const window = await launch.run(item.id);
    if (window) toast.show(`${fileName} is open in 3ds Max.`, 'ok');
  };

  return (
    <div className="max-state__actions">
      <Button
        size="sm"
        icon={MonitorUp}
        onClick={open}
        pending={launch.pending}
        disabledReason={items.data && !item ? 'This scene is not in the Project Explorer.' : null}
      >
        Open in 3ds Max
      </Button>
      {launch.error && <p className="max-state__line tone-danger">{launch.error.message}</p>}
    </div>
  );
}

/** One line with its dot, and what the person can do in that state. */
function ConnectionState({ status, project }: { status: MaxStatus; project: Project }) {
  if (!status.attachedScene) return null;
  if (!status.maxRunning) {
    return (
      <div className="max-state" data-connection="not-running">
        <StatusDot tone="neutral" label="3ds Max is not running" />
        <p className="max-state__line">The Attached Scene stays named. Open it again to go on.</p>
        <OpenInMax project={project} fileName={status.attachedScene.fileName} />
      </div>
    );
  }
  switch (status.connection) {
    case 'connected':
      return (
        <div className="max-state" data-connection="connected">
          <StatusDot tone="ok" label={maxConnectionLabels.connected} />
        </div>
      );
    case 'busy':
      return (
        <div className="max-state" data-connection="busy">
          <StatusDot tone="busy" label={status.busyText ?? maxConnectionLabels.busy} />
          <p className="max-state__line">{maxNotFreeSentences.busy} Requests wait.</p>
        </div>
      );
    case 'dialog-waiting':
      return (
        <div className="max-state" data-connection="dialog-waiting">
          <StatusDot tone="warning" label={maxConnectionLabels['dialog-waiting']} />
          <p className="max-state__line">{maxNotFreeSentences['dialog-waiting']}</p>
        </div>
      );
    case 'not-responding':
      return (
        <div className="max-state" data-connection="not-responding">
          <StatusDot tone="danger" label={maxConnectionLabels['not-responding']} />
          <p className="max-state__line tone-danger">The session is interrupted. Nothing more is sent.</p>
        </div>
      );
    default:
      return (
        <div className="max-state" data-connection="not-connected">
          <StatusDot tone="neutral" label={maxConnectionLabels['not-connected']} />
        </div>
      );
  }
}

/** After 3ds Max stopped responding or closed and is back: resume, or look at the last Recovery Point first. */
function InterruptedNotice({ project, session }: { project: Project; session: Session | undefined }) {
  const toast = useToast();
  const resume = useGuardAction((g) => g.session.resume(project.id));
  const go = async () => {
    const next = await resume.run();
    if (next) toast.show('A new session started, with a new Recovery Point.', 'ok');
  };
  return (
    <Notice tone="warning" title="The session was interrupted" testId="max-interrupted" className="max-panel__notice">
      <p>3ds Max is back. Resuming starts a new session with no Standing Approvals and takes a new Recovery Point.</p>
      <div className="max-panel__notice-actions">
        <Button
          size="sm"
          variant="primary"
          onClick={go}
          pending={resume.pending}
          disabledReason={project.archived ? archivedSentence(project.name) : null}
        >
          Resume the session
        </Button>
        <Link className="text-link max-panel__small" to={recoveryPointAddress(project.id, session?.recoveryPointId ?? null)}>
          See the Recovery Point
        </Link>
      </div>
      {resume.error && <p className="tone-danger max-panel__small">{resume.error.message}</p>}
    </Notice>
  );
}

function Selection({ status }: { status: MaxStatus }) {
  if (!status.attachedScene || !status.maxRunning) return null;
  if (status.selection.count === 0) return <p className="max-panel__muted">Nothing selected</p>;
  return (
    <div className="max-panel__selection">
      <p className="max-panel__small">
        {formatCount(status.selection.count)} {status.selection.count === 1 ? 'object' : 'objects'} selected
      </p>
      <ul className="max-panel__names">
        {status.selection.names.slice(0, MAX_NAMES).map((name) => (
          <li key={name}>{name}</li>
        ))}
        {status.selection.count > MAX_NAMES && (
          <li className="max-panel__muted">and {formatCount(status.selection.count - MAX_NAMES)} more</li>
        )}
      </ul>
    </div>
  );
}

export function MaxPanel({ project, onAttach }: { project: Project; onAttach: () => void }) {
  const status = forProject(
    useGuardQuery((g) => g.max.status(project.id), [project.id], ['max', 'projects']),
    project.id,
  );
  const session = forProject(useGuardQuery((g) => g.session.get(project.id), [project.id], ['session']), project.id);

  return (
    <>
      <Panel title="3ds Max" actions={<SampleTag />} className="side-panel max-panel">
        <QueryBoundary query={status} label="Loading 3ds Max" skeleton={<Skeleton lines={3} />}>
          {(s) => (
            <div className="max-panel__body">
              {s.attachedScene ? (
                <div className="max-panel__scene-line">
                  <FileBox size={14} strokeWidth={1.5} aria-hidden />
                  <span className="max-panel__file" title={s.attachedScene.path}>
                    {s.attachedScene.fileName}
                  </span>
                  <Button size="sm" variant="ghost" className="max-panel__switch" onClick={onAttach}>
                    Switch
                  </Button>
                </div>
              ) : (
                <div className="max-state" data-connection="no-scene">
                  <p className="max-panel__muted">No Attached Scene</p>
                  <p className="max-state__line">Attach a scene open in 3ds Max. Sthyra OS acts only on the Attached Scene.</p>
                  <div className="max-state__actions">
                    <Button size="sm" variant="secondary" disabledReason={archivedReason(project)} onClick={onAttach}>
                      Attach an open scene
                    </Button>
                  </div>
                </div>
              )}
              <ConnectionState status={s} project={project} />
              {s.sceneLock && s.attachedScene && (
                <p className="max-panel__lock" data-testid="max-scene-lock">
                  <Monitor size={13} strokeWidth={1.75} aria-hidden />
                  <span>
                    {s.sceneLock.person.name} also has this scene open on {s.sceneLock.workstation}.
                  </span>
                </p>
              )}
              {s.interrupted && s.attachedScene && s.maxRunning && s.connection === 'connected' && (
                <InterruptedNotice project={project} session={session.data} />
              )}
              <Selection status={s} />
            </div>
          )}
        </QueryBoundary>

        <SessionBlock project={project} session={session} hasScene={Boolean(status.data?.attachedScene)} />
      </Panel>
      <SampleStates project={project} status={status.data} />
    </>
  );
}
