// Scene, Health: three checks of the Attached Scene (?check=). A check only reads the scene; each fix is a Change.

import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ListChecks, Play, Unplug } from 'lucide-react';
import type { Finding, FindingGroup, Project, SceneCheck, SceneCheckKind } from '../../../../guard/types';
import { useGuardAction, useGuardQuery } from '../../../../guard/react';
import { plural } from '../../../../lib/format';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  Notice,
  QueryBoundary,
  SegmentedControl,
  Skeleton,
  StatusDot,
  TextArea,
  When,
  useToast,
  useMaxBlocked,
} from '../../../../components';
import { FindingRow } from './FindingRow';
import { CHECK_LEAD, checkKindLabels, checkKindReads, findingGroupLabels, findingGroupOrder } from './sceneText';
import './Health.css';

const CHECK_OPTIONS: { value: SceneCheckKind; label: string }[] = [
  { value: 'health', label: checkKindLabels.health },
  { value: 'pre-render', label: checkKindLabels['pre-render'] },
  { value: 'standards', label: checkKindLabels.standards },
];
const KINDS = new Set<string>(CHECK_OPTIONS.map((o) => o.value));

function Summary({ check }: { check: SceneCheck }) {
  // What is still to deal with: a fixed or ignored finding stays in the list but is not counted.
  const count = (severity: Finding['severity']) =>
    check.findings.filter((f) => f.severity === severity && (f.state === 'open' || f.state === 'fix-waiting')).length;
  const parts = [plural(count('problem'), 'problem'), plural(count('warning'), 'warning'), plural(count('note'), 'note')];
  if (check.kind === 'health' && check.memoryEstimateGb !== null) parts.push(`memory estimate ${check.memoryEstimateGb} GB`);
  return (
    <p className="health-summary num" data-testid="check-summary">
      {parts.join(' · ')}
    </p>
  );
}

function PreRenderBanner({ check }: { check: SceneCheck }) {
  const open = check.findings.filter((f) => f.severity === 'problem' && (f.state === 'open' || f.state === 'fix-waiting')).length;
  return (
    <div className={`health-banner health-banner--${check.passes ? 'ready' : 'not-ready'}`} role="status" data-testid="pre-render-banner">
      <StatusDot tone={check.passes ? 'ok' : 'danger'} label={check.passes ? 'Ready to render' : `Not ready: ${plural(open, 'problem')} open`} />
    </div>
  );
}

function Findings({ check, projectId, blocked, onIgnore }: { check: SceneCheck; projectId: string; blocked: string | null | undefined; onIgnore: (f: Finding) => void }) {
  if (check.findings.length === 0) {
    return (
      <EmptyState
        icon={ListChecks}
        size="sm"
        title="Nothing found"
        text={`${check.sceneFileName} passes this check. Run it again after the scene changes.`}
      />
    );
  }
  const groups = findingGroupOrder
    .map((group) => ({ group, findings: check.findings.filter((f) => f.group === group) }))
    .filter((g): g is { group: FindingGroup; findings: Finding[] } => g.findings.length > 0);
  return (
    <div className="health-groups">
      {groups.map(({ group, findings }) => (
        <section key={group} className="health-group" aria-label={findingGroupLabels[group]}>
          <h3 className="health-group__title">
            {findingGroupLabels[group]}
            <span className="health-group__count num">{findings.length}</span>
          </h3>
          <ul className="finding-list">
            {findings.map((finding) => (
              <FindingRow key={finding.id} finding={finding} projectId={projectId} blocked={blocked} onIgnore={onIgnore} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function HealthPanel({ project }: { project: Project }) {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const param = params.get('check');
  const kind: SceneCheckKind = param && KINDS.has(param) ? (param as SceneCheckKind) : 'health';
  const hasScene = project.attachedScene !== null;
  const blocked = useMaxBlocked(project);

  const checks = useGuardQuery((g) => g.scene.checks(project.id), [project.id], ['scene', 'changes']);
  const run = useGuardAction((g, k: SceneCheckKind) => g.scene.runCheck(project.id, k));
  const [ignoring, setIgnoring] = useState<Finding | null>(null);
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState<string | null>(null);
  const ignore = useGuardAction((g, id: string, text: string) => g.scene.ignore(id, text));

  const setKind = (next: SceneCheckKind) => {
    run.clearError();
    setParams(
      (prev) => {
        const out = new URLSearchParams(prev);
        if (next === 'health') out.delete('check');
        else out.set('check', next);
        return out;
      },
      { replace: true },
    );
  };

  const runCheck = async () => {
    const check = await run.run(kind);
    if (check) {
      checks.reload();
      toast.show(`${checkKindLabels[kind]} ran on ${check.sceneFileName}: ${plural(check.findings.length, 'finding')}.`, 'ok');
    }
  };

  const closeIgnore = () => {
    setIgnoring(null);
    setNote('');
    setNoteError(null);
    ignore.clearError();
  };

  const confirmIgnore = async () => {
    if (!ignoring) return;
    if (!note.trim()) {
      setNoteError('Write why this finding is ignored.');
      return;
    }
    const done = await ignore.run(ignoring.id, note);
    if (!done) return;
    closeIgnore();
    toast.show('Ignored. Your note stays with the finding.', 'ok');
  };

  const runButton = (
    <Button variant="secondary" icon={Play} pending={run.pending} disabledReason={blocked ?? null} onClick={runCheck}>
      Run the check
    </Button>
  );

  return (
    <div className="health" data-check={kind}>
      <div className="health__bar">
        <SegmentedControl label="Check" size="sm" options={CHECK_OPTIONS} value={kind} onChange={setKind} />
        {kind === 'standards' && (
          <p className="health__standards">
            The standards are listed in{' '}
            <Link className="text-link" to="/settings">
              Settings
            </Link>
            .
          </p>
        )}
      </div>
      <p className="health__lead">{CHECK_LEAD}</p>

      <QueryBoundary query={checks} label={`Loading ${checkKindLabels[kind]}`} skeleton={<Skeleton lines={5} />}>
        {(list) => {
          const check = list.find((c) => c.kind === kind) ?? null;
          return (
            <>
              <div className="health-head">
                <div className="health-head__facts">
                  <p className="health-head__file">{check?.sceneFileName ?? project.attachedScene?.fileName ?? 'No Attached Scene'}</p>
                  <p className="health-head__ran tone-muted">
                    {check ? (
                      <>
                        Last run <When iso={check.ranAt} />
                      </>
                    ) : (
                      'Not run yet'
                    )}
                  </p>
                </div>
                {runButton}
              </div>
              {run.error && <Notice tone="danger">{run.error.message}</Notice>}

              {!hasScene ? (
                <EmptyState
                  icon={Unplug}
                  title="No Attached Scene yet"
                  text="Attach an open 3ds Max scene from the Max panel in Chat. Then it can be checked here."
                  action={
                    <Link className="text-link" to={`/projects/${project.id}/chat?max=attach`}>
                      Attach an open scene
                    </Link>
                  }
                />
              ) : !check ? (
                <EmptyState
                  icon={ListChecks}
                  title={`${checkKindLabels[kind]} has not run on this scene`}
                  text={`Run the check to read ${project.attachedScene!.fileName} for ${checkKindReads[kind]}. It changes nothing.`}
                />
              ) : (
                <>
                  {kind === 'pre-render' && <PreRenderBanner check={check} />}
                  <Summary check={check} />
                  <Findings check={check} projectId={project.id} blocked={blocked} onIgnore={setIgnoring} />
                </>
              )}
            </>
          );
        }}
      </QueryBoundary>

      <ConfirmDialog
        open={ignoring !== null}
        title="Ignore this finding?"
        confirmLabel="Ignore"
        pending={ignore.pending}
        onConfirm={confirmIgnore}
        onCancel={closeIgnore}
        body={
          ignoring && (
            <div className="health-ignore">
              <p className="health-ignore__title">{ignoring.title}</p>
              <TextArea
                label="Why is it ignored?"
                value={note}
                onChange={(value) => {
                  setNote(value);
                  if (noteError && value.trim()) setNoteError(null);
                }}
                error={noteError ?? ignore.error?.message}
                rows={3}
                placeholder="For example: it is off on purpose for the night cameras."
              />
              <p className="tone-muted health-ignore__hint">The note is kept with the finding. Nothing in the scene changes.</p>
            </div>
          )
        }
      />
    </div>
  );
}
