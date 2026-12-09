// The right column: the 3ds Max panel with this session's Standing Approvals, then the Tasks panel.

import { useState } from 'react';
import { FileBox } from 'lucide-react';
import type { MaxStatus, OpenScene, Project, TaskItem } from '../../../guard/types';
import { useGuardAction, useGuardQuery } from '../../../guard/react';
import { changeKindLabels } from '../../../guard/labels';
import { formatCount } from '../../../lib/format';
import { Button, Panel, ProgressBar, RoleTag, SampleTag, Skeleton, StatusDot, useToast, When } from '../../../components';

const MAX_NAMES = 5;

function Connection({ status }: { status: MaxStatus }) {
  switch (status.connection) {
    case 'connected':
      return <StatusDot tone="ok" label="Connected" />;
    case 'busy':
      return <StatusDot tone="busy" label={status.busyText ?? 'Busy'} />;
    case 'dialog-waiting':
      return <StatusDot tone="warning" label="A dialog is waiting in Max" />;
    default:
      return <StatusDot tone="neutral" label="Not connected" />;
  }
}

function AttachScene({ project }: { project: Project }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [scenes, setScenes] = useState<OpenScene[] | null>(null);
  const load = useGuardAction((g) => g.max.openScenes());
  const attach = useGuardAction((g, fileName: string) => g.max.attach(project.id, fileName));

  const toggle = async () => {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    const found = await load.run();
    if (found) setScenes(found);
  };

  const choose = async (fileName: string) => {
    const result = await attach.run(fileName);
    if (result) {
      toast.show(`${fileName} is now the Attached Scene.`, 'ok');
      setOpen(false);
    }
  };

  return (
    <div className="max-panel__attach">
      <Button size="sm" variant="secondary" onClick={toggle} pending={load.pending} aria-expanded={open}>
        Attach an open scene
      </Button>
      {open && scenes && (
        <ul className="max-panel__scenes" aria-label="Scenes open in 3ds Max">
          {scenes.length === 0 && <li className="max-panel__muted">No scene is open in 3ds Max.</li>}
          {scenes.map((scene) => (
            <li key={scene.fileName}>
              <button type="button" className="max-panel__scene" onClick={() => choose(scene.fileName)} disabled={attach.pending}>
                <FileBox size={14} strokeWidth={1.5} aria-hidden />
                <span className="max-panel__scene-name">{scene.fileName}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {attach.error && <p className="tone-danger max-panel__small">{attach.error.message}</p>}
    </div>
  );
}

function MaxPanel({ project }: { project: Project }) {
  const status = useGuardQuery((g) => g.max.status(project.id), [project.id], ['max', 'projects']);
  const session = useGuardQuery((g) => g.session.get(project.id), [project.id], ['session']);
  const revoke = useGuardAction((g, id: string) => g.session.revokeStandingApproval(id));
  const s = status.data?.projectId === project.id ? status.data : undefined;
  const approvals = session.data?.projectId === project.id ? session.data.standingApprovals : undefined;

  return (
    <Panel title="3ds Max" actions={<SampleTag />} className="side-panel max-panel">
      {!s ? (
        <Skeleton lines={3} />
      ) : (
        <div className="max-panel__body">
          {s.attachedScene ? (
            <div className="max-panel__scene-line">
              <FileBox size={14} strokeWidth={1.5} aria-hidden />
              <span className="max-panel__file" title={s.attachedScene.path}>
                {s.attachedScene.fileName}
              </span>
            </div>
          ) : (
            <p className="max-panel__muted">No Attached Scene</p>
          )}
          <Connection status={s} />
          {s.attachedScene && s.selection.count > 0 && (
            <div className="max-panel__selection">
              <p className="max-panel__small">
                {formatCount(s.selection.count)} {s.selection.count === 1 ? 'object' : 'objects'} selected
              </p>
              <ul className="max-panel__names">
                {s.selection.names.slice(0, MAX_NAMES).map((name) => (
                  <li key={name}>{name}</li>
                ))}
                {s.selection.count > MAX_NAMES && (
                  <li className="max-panel__muted">and {formatCount(s.selection.count - MAX_NAMES)} more</li>
                )}
              </ul>
            </div>
          )}
          {s.attachedScene && s.selection.count === 0 && <p className="max-panel__muted">Nothing selected</p>}
          {!s.attachedScene && <AttachScene project={project} />}
        </div>
      )}

      <div className="max-panel__standing">
        <h3 className="side-panel__subhead">Standing Approvals</h3>
        {!approvals ? (
          <Skeleton lines={1} />
        ) : approvals.length === 0 ? (
          <p className="max-panel__muted">None this session.</p>
        ) : (
          <ul className="standing-list" aria-label="Standing Approvals">
            {approvals.map((a) => (
              <li key={a.id} className="standing-list__item">
                <div className="standing-list__text">
                  <span className="standing-list__kind">{changeKindLabels[a.kind]}</span>
                  <span className="standing-list__group">
                    {a.group.name} · {a.group.objectIds.length} {a.group.objectIds.length === 1 ? 'object' : 'objects'}
                  </span>
                  <span className="max-panel__muted">until this session ends</span>
                </div>
                <Button size="sm" variant="ghost" onClick={() => revoke.run(a.id)} pending={revoke.pending}>
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}

function TaskRow({ task }: { task: TaskItem }) {
  return (
    <li className={`task task--${task.state}`}>
      <div className="task__head tag-compact">
        <span className="task__title">{task.title}</span>
        {task.role && <RoleTag role={task.role} />}
      </div>
      {(task.state === 'running' || task.state === 'waiting') && (
        <>
          {task.state === 'running' ? (
            <ProgressBar value={task.progress} label={`${task.title} progress`} />
          ) : null}
          <span className="task__detail">
            {task.state === 'waiting' ? task.detail ?? 'Waiting' : task.detail}
          </span>
        </>
      )}
      {task.state === 'done' && (
        <span className="task__detail">
          Finished <When iso={task.finishedAt ?? task.startedAt} />
        </span>
      )}
      {task.state === 'failed' && task.error && <span className="task__error tone-danger">{task.error}</span>}
    </li>
  );
}

function TasksPanel({ project }: { project: Project }) {
  const tasks = useGuardQuery((g) => g.tasks.list(project.id), [project.id], ['tasks']);
  const list = tasks.data?.filter((t) => t.projectId === project.id);
  const groups = list
    ? [
        { id: 'running', title: 'Running', rows: list.filter((t) => t.state === 'running' || t.state === 'waiting') },
        { id: 'done', title: 'Done', rows: list.filter((t) => t.state === 'done') },
        { id: 'failed', title: 'Failed', rows: list.filter((t) => t.state === 'failed') },
      ]
    : [];

  return (
    <Panel title="Tasks" count={list?.length} className="side-panel tasks-panel">
      {!list ? (
        <Skeleton lines={4} />
      ) : list.length === 0 ? (
        <p className="max-panel__muted">No tasks yet in this Project.</p>
      ) : (
        groups
          .filter((g) => g.rows.length > 0)
          .map((group) => (
            <div key={group.id} className="tasks-panel__group">
              <h3 className="side-panel__subhead">
                {group.title} <span className="num side-panel__count">{group.rows.length}</span>
              </h3>
              <ul className="tasks-panel__list">
                {group.rows.map((task) => (
                  <TaskRow key={task.id} task={task} />
                ))}
              </ul>
            </div>
          ))
      )}
    </Panel>
  );
}

export function MaxTasksPanel({ project }: { project: Project }) {
  return (
    <div className="side-stack">
      <MaxPanel project={project} />
      <TasksPanel project={project} />
    </div>
  );
}
