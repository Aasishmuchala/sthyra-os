// One sheet that follows a Change through its states: the person's approval, the apply progress,
// the before-and-after compare with Keep or Reverse, and the record view.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Check, Circle, FileBox, LoaderCircle, Lock, UserRound } from 'lucide-react';
import type { Change, Project } from '../../../guard/types';
import { GuardError } from '../../../guard/types';
import { useGuardAction, useGuardQuery } from '../../../guard/react';
import { applyStepLabels, changeKindLabels, requestKindLabels, roleLabels } from '../../../guard/labels';
import {
  Button,
  ChangeStateTag,
  Checkbox,
  ConfirmDialog,
  KeyValue,
  Money,
  Notice,
  Picture,
  ProgressBar,
  RoleTag,
  Sheet,
  useToast,
  When,
} from '../../../components';
import { CompareFrame } from './CompareFrame';
import './DecisionSheet.css';

type View = 'approval' | 'progress' | 'compare' | 'record';

function ItemTable({ change, showLocked = false }: { change: Change; showLocked?: boolean }) {
  return (
    <table className="item-table">
      <thead>
        <tr>
          <th scope="col">Object</th>
          <th scope="col">Old value</th>
          <th scope="col">New value</th>
        </tr>
      </thead>
      <tbody>
        {change.items.map((item) => (
          <tr key={item.objectId + item.property}>
            <td>
              <span className="item-table__object">{item.objectName}</span>
              <span className="item-table__property">{item.property}</span>
              {showLocked && item.locked && (
                <span className="item-table__locked">
                  <Lock size={11} strokeWidth={2} aria-hidden />
                  In the Locked Set
                </span>
              )}
            </td>
            <td className="item-table__old">{item.before}</td>
            <td className="item-table__new">{item.after}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function DecisionBand({ name, workstation }: { name: string; workstation: string }) {
  return (
    <div className="decision-band">
      <span className="decision-band__label">Your decision</span>
      <div className="decision-band__person">
        <span className="decision-band__avatar" aria-hidden>
          <UserRound size={16} strokeWidth={1.75} />
        </span>
        <span className="decision-band__who">
          <span className="decision-band__name">{name}</span>
          <span className="decision-band__seat">{workstation} · this Seat decides</span>
        </span>
      </div>
      <p className="decision-band__sentence">Only a person can approve a Change. The AI asked for this; it cannot approve it.</p>
    </div>
  );
}

function ApprovalBody({
  change,
  standing,
  onStanding,
  error,
}: {
  change: Change;
  standing: boolean;
  onStanding: (v: boolean) => void;
  error: GuardError | null;
}) {
  const n = change.group.objectIds.length;
  return (
    <div className="decision">
      <div className="decision__intro">
        <h3 className="decision__title">{change.title}</h3>
        <p className="decision__kind">
          {changeKindLabels[change.kind]} · {requestKindLabels[change.requestKind]} · {change.id}
        </p>
      </div>

      <div className="decision__scene">
        <span className="decision__scene-label label">Attached Scene</span>
        <span className="decision__scene-file">
          <FileBox size={16} strokeWidth={1.75} aria-hidden />
          {change.sceneFileName}
        </span>
      </div>

      <p className="decision__asked">
        Asked by <strong>{change.requestedBy.name}</strong> through the <RoleTag role={change.role} /> Role
        <span aria-hidden> · </span>
        <When iso={change.createdAt} />
        {change.costCents > 0 && (
          <>
            <span aria-hidden> · </span>
            prepared for <Money cents={change.costCents} />
          </>
        )}
      </p>

      <section className="decision__section" aria-label="What changes">
        <h4 className="decision__section-title label">
          What changes · {change.items.length} {change.items.length === 1 ? 'object' : 'objects'}
        </h4>
        <ItemTable change={change} showLocked />
      </section>

      <figure className="decision__before">
        <Picture media={change.beforeMedia} ratio="4/3" placeholderLabel="Before · region render" />
        <figcaption className="decision__caption">Before · region render</figcaption>
      </figure>

      <div className="decision__standing">
        <Checkbox
          label="Give a Standing Approval for this session"
          checked={standing && change.standingApproval.eligible}
          onChange={onStanding}
          description={`${changeKindLabels[change.kind]} on ${change.group.name} (${n} ${n === 1 ? 'object' : 'objects'}), until this session ends`}
          disabledReason={change.standingApproval.eligible ? null : change.standingApproval.reason ?? 'Not available for this Change.'}
        />
      </div>

      {/* Any refusal from approve (the Locked Set, a Standing Approval no longer available, an Extension switched off, …) stays here, in the sheet. */}
      {error && (
        <div role="alert" data-testid="approval-error">
          <Notice tone="danger" title="Not applied">
            <span className="tone-danger">{error.message}</span>
          </Notice>
        </div>
      )}
    </div>
  );
}

function ProgressBody({ change }: { change: Change }) {
  const step = change.applyProgress?.step ?? 1;
  const of = change.applyProgress?.of ?? applyStepLabels.length;
  return (
    <div className="decision">
      <div className="decision__intro">
        <h3 className="decision__title">{change.title}</h3>
        <p className="decision__kind">Approved. Applying in {change.sceneFileName}.</p>
      </div>
      <ol className="apply-steps" aria-label="Apply steps">
        {applyStepLabels.map((label, i) => {
          const n = i + 1;
          const state = n < step ? 'done' : n === step ? 'current' : 'next';
          return (
            <li key={label} className={`apply-steps__item is-${state}`} aria-current={state === 'current' ? 'step' : undefined}>
              <span className="apply-steps__icon" aria-hidden>
                {state === 'done' ? (
                  <Check size={14} strokeWidth={2.25} />
                ) : state === 'current' ? (
                  <LoaderCircle size={14} strokeWidth={2} className="spin" />
                ) : (
                  <Circle size={12} strokeWidth={1.75} />
                )}
              </span>
              <span>{label}</span>
            </li>
          );
        })}
      </ol>
      <ProgressBar value={(step - 0.5) / of} label="Applying the Change" />
      <p className="decision__muted">This takes a moment. The sheet stays open until the after region is rendered.</p>
    </div>
  );
}

function CompareBody({ change }: { change: Change }) {
  return (
    <div className="decision decision--compare">
      <CompareFrame before={change.beforeMedia} after={change.afterMedia} />
      <div className="compare-meta">
        <div className="compare-meta__head">
          <div className="compare-meta__titles">
            <span className="compare-meta__title">{change.title}</span>
            <span className="decision__muted">
              {change.sceneFileName} · Change Record <span className="compare-meta__record">{change.recordId ?? 'not written'}</span>
            </span>
          </div>
          {change.approvalVia === 'standing-approval' && (
            <span className="decision__muted">Applied under your Standing Approval.</span>
          )}
        </div>
        <ItemTable change={change} />
      </div>
    </div>
  );
}

function RecordBody({ change, projectId }: { change: Change; projectId: string }) {
  const decided: ReactNode =
    change.decidedBy && change.decidedAt ? (
      <>
        {change.decidedBy.name}
        {change.approvalVia === 'standing-approval' ? ' (Standing Approval)' : ''} · <When iso={change.decidedAt} />
      </>
    ) : (
      'Not decided'
    );
  const rows: { label: ReactNode; value: ReactNode }[] = [
    { label: 'Outcome', value: <ChangeStateTag state={change.state} /> },
    { label: change.state === 'rejected' ? 'Rejected by' : 'Approved by', value: decided },
  ];
  if (change.verdictAt && (change.state === 'kept' || change.state === 'reversed')) {
    rows.push({ label: change.state === 'kept' ? 'Kept' : 'Reversed', value: <When iso={change.verdictAt} /> });
  }
  rows.push(
    {
      label: 'Asked by',
      value: (
        <>
          {change.requestedBy.name} · {roleLabels[change.role]}
        </>
      ),
    },
    { label: 'Attached Scene', value: change.sceneFileName },
    { label: 'Change Record', value: change.recordId ?? (change.state === 'rejected' ? 'None. Nothing was applied.' : 'None') },
  );
  if (!change.reversible && change.notReversibleReason) rows.push({ label: 'Reversal', value: change.notReversibleReason });

  return (
    <div className="decision">
      <KeyValue rows={rows} />
      <section className="decision__section" aria-label="Objects">
        <h4 className="decision__section-title label">Objects</h4>
        <ItemTable change={change} />
      </section>
      <div className="record-pictures">
        <figure>
          <Picture media={change.beforeMedia} ratio="4/3" placeholderLabel="Before · region render" />
          <figcaption className="decision__caption">Before</figcaption>
        </figure>
        <figure>
          <Picture media={change.afterMedia} ratio="4/3" placeholderLabel={change.state === 'rejected' ? 'Not applied' : 'After · region render'} />
          <figcaption className="decision__caption">After</figcaption>
        </figure>
      </div>
      <Link className="text-link decision__history" to={`/projects/${projectId}/history`}>
        See it in History
      </Link>
    </div>
  );
}

type ReverseResult = { ok: true; change: Change } | { ok: false; objectNames: string[] };

export function DecisionSheet({ project, changeId, onClose }: { project: Project; changeId: string | null; onClose: () => void }) {
  const toast = useToast();
  const query = useGuardQuery((g) => (changeId ? g.changes.get(changeId) : Promise.resolve(null)), [changeId], ['changes']);
  const settings = useGuardQuery((g) => g.settings.get(), [], ['settings']);
  const seat = settings.data?.seats.find((s) => s.current);

  const approve = useGuardAction((g, id: string, standingApproval: boolean) => g.decisions.approve(id, { standingApproval }));
  const reject = useGuardAction((g, id: string) => g.decisions.reject(id));
  const keep = useGuardAction((g, id: string) => g.decisions.keep(id));
  const reverse = useGuardAction(async (g, id: string, confirmDiffering: boolean): Promise<ReverseResult> => {
    try {
      return { ok: true, change: await g.decisions.reverse(id, { confirmDiffering }) };
    } catch (error) {
      if (error instanceof GuardError && error.code === 'objects-differ') {
        return { ok: false, objectNames: error.details?.objectNames ?? [] };
      }
      throw error;
    }
  });

  const [standing, setStanding] = useState(false);
  const [differing, setDiffering] = useState<string[] | null>(null);

  // A new Change starts with a clear form.
  useEffect(() => {
    setStanding(false);
    setDiffering(null);
    approve.clearError();
    keep.clearError();
    reverse.clearError();
    reject.clearError();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [changeId]);

  const change = query.data && query.data.id === changeId ? query.data : null;
  const notHere =
    changeId !== null &&
    ((query.state === 'error' && query.error?.code === 'not-found') || (change !== null && change.projectId !== project.id));

  // An unknown id: say so once per visit and remove the parameter. Once the parameter is gone the
  // marker resets, so a second visit to the same unknown id says so again.
  const reported = useRef<string | null>(null);
  useEffect(() => {
    if (changeId === null) reported.current = null;
  }, [changeId]);
  useEffect(() => {
    if (!notHere || reported.current === changeId) return;
    reported.current = changeId;
    toast.show('That Change is not in this Project.', 'danger');
    onClose();
  }, [notHere, changeId, toast, onClose]);

  const open = Boolean(change && !notHere);
  const view: View | null = !change
    ? null
    : change.state === 'applying' || (change.state === 'awaiting-approval' && approve.pending)
      ? 'progress'
      : change.state === 'awaiting-approval'
        ? 'approval'
        : change.state === 'awaiting-verdict'
          ? 'compare'
          : 'record';

  // The sheet keeps one dialog as the Change moves on. When the focused control disappears with
  // the old content, hand focus to the dialog itself so the keyboard stays inside it.
  useEffect(() => {
    if (!view) return;
    const dialog = document.querySelector<HTMLElement>(`[role="dialog"][data-sheet="${view}"]`);
    if (dialog && !dialog.contains(document.activeElement)) dialog.focus({ preventScroll: true });
  }, [view]);

  if (!open || !change || !view) return null;

  const doApprove = () => approve.run(change.id, standing && change.standingApproval.eligible);
  const doReject = async () => {
    const result = await reject.run(change.id);
    if (result) {
      onClose();
      toast.show('Rejected. Nothing changed in the scene.');
    }
  };
  const doKeep = async () => {
    const result = await keep.run(change.id);
    if (result) toast.show('Kept. Written to History.', 'ok');
  };
  const doReverse = async (confirmDiffering: boolean) => {
    const result = await reverse.run(change.id, confirmDiffering);
    if (!result) return;
    if (result.ok) {
      setDiffering(null);
      toast.show('Reversed. The previous values are back.', 'ok');
    } else {
      setDiffering(result.objectNames);
    }
  };

  const busy = approve.pending || reject.pending || keep.pending || reverse.pending;
  const actionError = keep.error ?? reverse.error ?? reject.error;

  let sheet: ReactNode;
  if (view === 'approval') {
    sheet = (
      <Sheet
        open
        onClose={onClose}
        title="Your decision"
        dataSheet="approval"
        width={640}
        className="decision-sheet decision-sheet--approval"
        header={<DecisionBand name={seat?.person.name ?? 'You'} workstation={seat?.workstation ?? 'This workstation'} />}
        footer={
          <>
            <span className="decision-sheet__foot-note">
              Approve applies it in {change.sceneFileName} as one undo step and writes a Change Record.
            </span>
            <Button variant="secondary" onClick={doReject} pending={reject.pending} disabled={busy && !reject.pending}>
              Reject
            </Button>
            <Button variant="primary" icon={Check} onClick={doApprove} pending={approve.pending} disabled={busy && !approve.pending}>
              Approve
            </Button>
          </>
        }
      >
        <ApprovalBody change={change} standing={standing} onStanding={setStanding} error={approve.error ?? reject.error} />
      </Sheet>
    );
  } else if (view === 'progress') {
    sheet = (
      <Sheet
        open
        onClose={onClose}
        title="Applying in 3ds Max"
        label={`${change.id} · ${changeKindLabels[change.kind]}`}
        dataSheet="progress"
        width={640}
        dismissable={false}
        className="decision-sheet"
      >
        <ProgressBody change={change} />
      </Sheet>
    );
  } else if (view === 'compare') {
    sheet = (
      <Sheet
        open
        onClose={onClose}
        title="Before and after"
        label={`${change.id} · Keep or Reverse?`}
        dataSheet="compare"
        width={960}
        className="decision-sheet decision-sheet--compare"
        footer={
          <>
            <span className="decision-sheet__foot-note">
              {change.reversible
                ? 'Keep writes it to History. Reverse puts the previous values back from the Change Record.'
                : change.notReversibleReason}
            </span>
            {actionError && <span className="tone-danger decision-sheet__foot-error">{actionError.message}</span>}
            <Button
              variant="secondary"
              onClick={() => doReverse(false)}
              pending={reverse.pending}
              disabled={busy && !reverse.pending}
              disabledReason={change.reversible ? null : 'Not reversible'}
            >
              Reverse
            </Button>
            <Button variant="primary" icon={Check} onClick={doKeep} pending={keep.pending} disabled={busy && !keep.pending}>
              Keep
            </Button>
          </>
        }
      >
        <CompareBody change={change} />
      </Sheet>
    );
  } else {
    sheet = (
      <Sheet
        open
        onClose={onClose}
        title={change.title}
        label={`Change Record · ${change.id}`}
        dataSheet="record"
        width={640}
        className="decision-sheet"
      >
        <RecordBody change={change} projectId={project.id} />
      </Sheet>
    );
  }

  return (
    <>
      {sheet}
      <ConfirmDialog
        open={differing !== null}
        title="Some objects changed after this Change"
        tone="danger"
        body={
          <div className="differ">
            <p>
              {differing && differing.length === 1 ? 'This object has' : 'These objects have'} a different value now than the
              one this Change wrote. Reversing puts the old value back and overwrites that later work.
            </p>
            <ul className="differ__list">
              {(differing ?? []).map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
          </div>
        }
        confirmLabel="Reverse anyway"
        cancelLabel="Cancel"
        pending={reverse.pending}
        onConfirm={() => doReverse(true)}
        onCancel={() => setDiffering(null)}
      />
    </>
  );
}
