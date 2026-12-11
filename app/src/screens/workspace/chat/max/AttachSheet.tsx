// The attach sheet (`?max=attach`): every 3ds Max window on this workstation, and which one is the Attached Scene.
// Everything that can refuse an attach is read from the window itself, so the sheet asks or refuses before it
// detaches anything: a switch never leaves the Project with no scene by surprise.

import { useState } from 'react';
import { FileBox, MonitorX } from 'lucide-react';
import type { ExplorerItem, MaxInstance, MaxStatus, Project, Session } from '../../../../guard/types';
import { useGuardAction, useGuardQuery } from '../../../../guard/react';
import { archivedSentence, maxConnectionLabels } from '../../../../guard/labels';
import { plural } from '../../../../lib/format';
import { Button, ConfirmDialog, EmptyState, Notice, QueryBoundary, Sheet, Skeleton, StatusDot, Tag, useToast } from '../../../../components';

const STATE_TONES = { connected: 'ok', busy: 'busy', 'dialog-waiting': 'warning', 'not-responding': 'danger' } as const;

interface Choice {
  window: MaxInstance;
  fileName: string;
  /** The scene is outside this Project and is linked on the way. */
  link: boolean;
}

/** Why a window cannot be chosen, in the Guard's own words; null when it can. */
function refusal(w: MaxInstance, project: Project, names: Map<string, string>): string | null {
  if (project.archived) return archivedSentence(project.name);
  if (!w.fileName) return 'No scene is open in this window.';
  if (w.attachedToProjectId && w.attachedToProjectId !== project.id) {
    return `Attached to ${names.get(w.attachedToProjectId) ?? 'another Project'}. Detach it there first.`;
  }
  if (w.openElsewhere) {
    return `${w.openElsewhere.person.name} has it open on ${w.openElsewhere.workstation}. Two Seats do not change one scene at the same time.`;
  }
  return null;
}

function WindowTag({ w, project, inThisProject, names }: { w: MaxInstance; project: Project; inThisProject: boolean; names: Map<string, string> }) {
  if (w.attachedToProjectId === project.id) {
    return (
      <Tag tone="accent" className="tag-compact">
        Attached here
      </Tag>
    );
  }
  if (w.attachedToProjectId) {
    return <Tag className="tag-compact">Attached to {names.get(w.attachedToProjectId) ?? 'another Project'}</Tag>;
  }
  if (w.openElsewhere) {
    return (
      <Tag tone="warning" className="tag-compact">
        Open on {w.openElsewhere.workstation} by {w.openElsewhere.person.name}
      </Tag>
    );
  }
  if (w.fileName && !inThisProject) return <Tag className="tag-compact">Not part of this Project</Tag>;
  return null;
}

function WindowList({
  project,
  status,
  scenes,
  session,
  names,
  onDone,
}: {
  project: Project;
  status: MaxStatus;
  scenes: ExplorerItem[];
  session: Session | undefined;
  names: Map<string, string>;
  onDone: () => void;
}) {
  const toast = useToast();
  const [asking, setAsking] = useState<Choice | null>(null);
  const [switching, setSwitching] = useState<Choice | null>(null);
  const [detaching, setDetaching] = useState(false);
  const attach = useGuardAction(async (g, choice: Choice, replace: boolean) => {
    if (replace) await g.max.detach(project.id);
    return g.max.attach(project.id, choice.fileName, choice.link ? { linkScene: true } : undefined);
  });
  const detach = useGuardAction((g) => g.max.detach(project.id));

  const current = status.attachedScene;
  const inThisProject = (fileName: string | null) =>
    Boolean(fileName) && scenes.some((i) => i.projectId === project.id && i.section === 'scenes' && i.name === fileName);
  const dropped = session?.standingApprovals.length ?? 0;
  const droppedText =
    dropped === 0 ? 'This session has no Standing Approvals.' : `${plural(dropped, 'Standing Approval')} ${dropped === 1 ? 'is' : 'are'} dropped.`;

  const run = async (choice: Choice) => {
    const result = await attach.run(choice, Boolean(current));
    setAsking(null);
    setSwitching(null);
    if (result) {
      toast.show(`${choice.fileName} is now the Attached Scene. A new session started with a Recovery Point.`, 'ok');
      onDone();
    }
  };

  const choose = (w: MaxInstance) => {
    if (!w.fileName) return;
    const choice: Choice = { window: w, fileName: w.fileName, link: !inThisProject(w.fileName) };
    attach.clearError();
    if (current) setSwitching(choice);
    else if (choice.link) setAsking(choice);
    else void run(choice);
  };

  const confirmDetach = async () => {
    const result = await detach.run();
    setDetaching(false);
    if (result) toast.show('Detached. The session ended.', 'ok');
  };

  if (status.instances.length === 0) {
    return (
      <EmptyState
        icon={MonitorX}
        title="No 3ds Max window is open"
        text={
          status.maxRunning
            ? 'Open a scene in 3ds Max on this workstation. Its window appears here.'
            : '3ds Max is not running on this workstation. Open it with a scene, and the window appears here.'
        }
      />
    );
  }

  return (
    <div className="attach">
      <ul className="attach__list" aria-label="3ds Max windows">
        {status.instances.map((w) => {
          const reason = refusal(w, project, names);
          const isHere = w.attachedToProjectId === project.id;
          const name = w.fileName ?? 'No scene open';
          return (
            <li key={w.id} className={['attach__window', isHere ? 'is-attached' : ''].filter(Boolean).join(' ')} data-window={w.id}>
              <div className="attach__head">
                <FileBox size={14} strokeWidth={1.5} aria-hidden className="attach__icon" />
                <span className="attach__name" title={w.path ?? name}>
                  {name}
                </span>
                <WindowTag w={w} project={project} inThisProject={inThisProject(w.fileName)} names={names} />
              </div>
              <div className="attach__meta">
                <span>{w.maxVersion}</span>
                <span aria-hidden>·</span>
                <StatusDot tone={STATE_TONES[w.state]} label={maxConnectionLabels[w.state]} />
              </div>
              {!isHere && (
                <div className="attach__action">
                  <Button
                    size="sm"
                    variant="secondary"
                    aria-label={`${current ? 'Switch to' : 'Attach'} ${name}`}
                    onClick={() => choose(w)}
                    pending={attach.pending && (asking?.window.id === w.id || switching?.window.id === w.id)}
                    disabledReason={reason}
                  >
                    {current ? 'Switch to this' : 'Attach'}
                  </Button>
                </div>
              )}
              {asking?.window.id === w.id && (
                <div className="attach__ask" role="group" aria-label={`Link ${asking.fileName}`}>
                  <p>
                    {asking.fileName} is not part of {project.name}. Linking adds it to the Project Explorer where it is;
                    nothing is copied.
                  </p>
                  <div className="attach__ask-actions">
                    <Button size="sm" variant="primary" onClick={() => run(asking)} pending={attach.pending} data-autofocus>
                      Link {asking.fileName} to {project.name} and attach
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setAsking(null)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {attach.error && <Notice tone="danger">{attach.error.message}</Notice>}

      {current && (
        <div className="attach__detach">
          <p className="max-panel__muted">Detaching ends the session. Nothing in the scene changes.</p>
          <Button size="sm" variant="ghost" onClick={() => setDetaching(true)}>
            Detach
          </Button>
          {detach.error && <p className="tone-danger max-panel__small">{detach.error.message}</p>}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(switching)}
        title={switching ? `Switch to ${switching.fileName}?` : 'Switch'}
        body={
          switching && current ? (
            <>
              <p>
                The session on {current.fileName} ends. {droppedText} A new session starts on {switching.fileName}, with a new
                Recovery Point.
              </p>
              {switching.link && (
                <p>
                  {switching.fileName} is not part of {project.name}. It is linked to the Project where it is; nothing is copied.
                </p>
              )}
              <p>Changes waiting for your decision stay.</p>
            </>
          ) : null
        }
        confirmLabel={switching?.link ? 'Link and switch' : 'Switch'}
        pending={attach.pending}
        onConfirm={() => switching && run(switching)}
        onCancel={() => setSwitching(null)}
      />
      <ConfirmDialog
        open={detaching}
        title={current ? `Detach ${current.fileName}?` : 'Detach'}
        body={
          <p>
            The session ends. {droppedText} Changes waiting for your decision stay; they can be approved once a scene is attached
            again.
          </p>
        }
        confirmLabel="Detach"
        pending={detach.pending}
        onConfirm={confirmDetach}
        onCancel={() => setDetaching(false)}
      />
    </div>
  );
}

function AttachBody({ project, onDone }: { project: Project; onDone: () => void }) {
  const status = useGuardQuery((g) => g.max.status(project.id), [project.id], ['max', 'projects']);
  const scenes = useGuardQuery((g) => g.explorer.list(project.id), [project.id], ['explorer']);
  const projects = useGuardQuery((g) => g.projects.list(), [], ['projects']);
  const session = useGuardQuery((g) => g.session.get(project.id), [project.id], ['session']);
  const names = new Map((projects.data ?? []).map((p) => [p.id, p.name]));

  return (
    <QueryBoundary query={status} label="Loading the 3ds Max windows" skeleton={<Skeleton lines={5} />}>
      {(s) => (
        <QueryBoundary query={scenes} label="Loading the Project's scenes" skeleton={<Skeleton lines={5} />}>
          {(items) => (
            <>
              <p className="attach__intro">
                Every 3ds Max window on this workstation. Sthyra OS acts only on the Attached Scene, and only while it is attached.
              </p>
              <WindowList
                project={project}
                status={s}
                scenes={items}
                session={session.data?.projectId === project.id ? session.data : undefined}
                names={names}
                onDone={onDone}
              />
            </>
          )}
        </QueryBoundary>
      )}
    </QueryBoundary>
  );
}

export function AttachSheet({ project, open, onClose }: { project: Project; open: boolean; onClose: () => void }) {
  const hasScene = Boolean(project.attachedScene);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      label={project.name}
      title={hasScene ? 'Switch the Attached Scene' : 'Attach an open scene'}
      dataSheet="max-attach"
      width={520}
    >
      {open && <AttachBody project={project} onDone={onClose} />}
    </Sheet>
  );
}
