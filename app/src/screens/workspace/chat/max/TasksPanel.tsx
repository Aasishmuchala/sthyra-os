// The Tasks panel: running, waiting, done and failed. A Task that follows something opens it.

import { Link } from 'react-router';
import { ChevronRight, ListTodo } from 'lucide-react';
import type { Project, TaskItem } from '../../../../guard/types';
import { useGuardQuery } from '../../../../guard/react';
import { EmptyState, Panel, ProgressBar, QueryBoundary, RoleTag, Skeleton, When } from '../../../../components';
import { taskAddress, taskLinkTargets } from './addresses';

function TaskTitle({ task }: { task: TaskItem }) {
  if (!task.link) return <span className="task__title">{task.title}</span>;
  return (
    <Link className="task__title task__link" to={taskAddress(task.projectId, task.link)} title={taskLinkTargets[task.link.kind]}>
      <span>{task.title}</span>
      <ChevronRight className="task__chevron" size={12} strokeWidth={2} aria-hidden />
    </Link>
  );
}

function TaskRow({ task }: { task: TaskItem }) {
  return (
    <li className={`task task--${task.state}`} data-task-id={task.id}>
      <div className="task__head tag-compact">
        <TaskTitle task={task} />
        {task.role && <RoleTag role={task.role} />}
      </div>
      {(task.state === 'running' || task.state === 'waiting') && (
        <>
          {task.state === 'running' ? <ProgressBar value={task.progress} label={`${task.title} progress`} /> : null}
          <span className="task__detail">{task.state === 'waiting' ? task.detail ?? 'Waiting' : task.detail}</span>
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

export function TasksPanel({ project }: { project: Project }) {
  const tasks = useGuardQuery((g) => g.tasks.list(project.id), [project.id], ['tasks']);
  const list = tasks.data?.filter((t) => t.projectId === project.id);

  return (
    <Panel title="Tasks" count={list?.length} className="side-panel tasks-panel">
      <QueryBoundary query={tasks} label="Loading Tasks" skeleton={<Skeleton lines={4} />}>
        {() => {
          const rows = list ?? [];
          if (rows.length === 0) {
            return (
              <EmptyState
                size="sm"
                icon={ListTodo}
                title="No tasks yet in this Project"
                text="Work asked for in Chat appears here while it runs, then stays as done or failed."
              />
            );
          }
          const groups = [
            { id: 'running', title: 'Running', rows: rows.filter((t) => t.state === 'running' || t.state === 'waiting') },
            { id: 'done', title: 'Done', rows: rows.filter((t) => t.state === 'done') },
            { id: 'failed', title: 'Failed', rows: rows.filter((t) => t.state === 'failed') },
          ];
          return groups
            .filter((g) => g.rows.length > 0)
            .map((group) => (
              <div key={group.id} className="tasks-panel__group">
                <h3 className="side-panel__subhead">
                  {group.title} <span className="num side-panel__count">{group.rows.length}</span>
                </h3>
                <ul className="tasks-panel__list" aria-label={`${group.title} tasks`}>
                  {group.rows.map((task) => (
                    <TaskRow key={task.id} task={task} />
                  ))}
                </ul>
              </div>
            ));
        }}
      </QueryBoundary>
    </Panel>
  );
}
