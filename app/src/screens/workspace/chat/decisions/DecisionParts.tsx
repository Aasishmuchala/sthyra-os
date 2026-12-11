// Parts of the decision sheet for the strictest case: a Free Script's text, the facts of the strictest setting,
// the Guard's after-check, how a Change was reversed, and why 3ds Max is not free to decide now.

import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Check } from 'lucide-react';
import type { AfterCheck, Change, FreeScriptText, MaxStatus, RecoveryPoint } from '../../../../guard/types';
import { SESSION_INTERRUPTED_SENTENCE, maxNotFreeSentences } from '../../../../guard/labels';
import { KeyValue, Notice } from '../../../../components';
import './decisions.css';

const LANGUAGE: Record<FreeScriptText['language'], string> = { maxscript: 'MAXScript', python: 'Python' };

/** Why 3ds Max cannot take a decision now (N8), or null when it is free. */
export function maxNotFreeReason(status: MaxStatus | undefined): string | null {
  if (!status) return null;
  if (status.connection === 'connected') return status.interrupted ? SESSION_INTERRUPTED_SENTENCE : null;
  return maxNotFreeSentences[status.connection];
}

/** The script as the person reads it before approving: numbered lines, scrolling inside itself. */
export function ScriptBlock({ script }: { script: FreeScriptText }) {
  const lines = script.code.split('\n');
  return (
    <section className="script" aria-label="What it would run">
      <div className="script__head">
        <h4 className="label script__title">What it would run</h4>
        <span className="script__facts">
          {LANGUAGE[script.language]} · {script.lineCount} {script.lineCount === 1 ? 'line' : 'lines'}
        </span>
      </div>
      <div className="script__frame" tabIndex={0} role="region" aria-label="Script text">
        <ol className="script__lines">
          {lines.map((line, i) => (
            <li key={i} className="script__line">
              <span className="script__n" aria-hidden>
                {i + 1}
              </span>
              <code className="script__code">{line || ' '}</code>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/** What the script says it does, marked as not checked. */
export function StatedPurpose({ script }: { script: FreeScriptText }) {
  return (
    <section className="decision__section" aria-label="What it says it does">
      <h4 className="label decision__section-title">What it says it does</h4>
      <p className="script__purpose">{script.statedPurpose || 'It gave no purpose.'}</p>
      <p className="decision__muted">Stated by the AI, not checked. Only the after-check says what it really did.</p>
    </section>
  );
}

/** N8-s1, as a short list. */
export function StrictFacts() {
  return (
    <section className="strict" aria-label="The strictest setting">
      <p className="strict__lead">A Free Script cannot say what it will do before it runs. So:</p>
      <ul className="strict__list">
        <li>you read it</li>
        <li>a Recovery Point is taken first</li>
        <li>the Locked Set is compared before and after</li>
        <li>it is never covered by a Standing Approval</li>
      </ul>
    </section>
  );
}

/** One line naming the Recovery Point taken before a Change. */
export function RecoveryPointLine({ change, points }: { change: Change; points: RecoveryPoint[] | undefined }) {
  if (!change.recoveryPointId || !points) return null;
  const point = points.find((p) => p.id === change.recoveryPointId);
  return (
    <p className="recovery-line">
      <span className="recovery-line__label">Recovery Point taken before it</span>
      {point ? (
        <span className="recovery-line__file">{point.fileName}</span>
      ) : (
        <span className="recovery-line__gone">No longer kept. At most five Recovery Points are kept for a Project.</span>
      )}
    </p>
  );
}

function names(list: { objectName: string }[]): string {
  return list.map((d) => d.objectName).join(', ');
}

function declaredText(check: AfterCheck): ReactNode {
  switch (check.declared) {
    case 'matches':
      return 'Matches what it declared';
    case 'changed-more-than-declared':
      return (
        <span className="tone-danger">
          Changed more than it declared{check.outsideDeclared.length > 0 ? `: ${check.outsideDeclared.join(', ')}` : ''}
        </span>
      );
    case 'not-declared':
      return 'Could not say what it would do';
  }
}

/** Why the Guard undid the step, in one sentence. */
function undoneReason(change: Change, check: AfterCheck): string {
  const what =
    check.lockedSet === 'differs'
      ? `It changed the Locked Set (${names(check.differing)}).`
      : check.declared === 'changed-more-than-declared'
        ? `It changed more than it declared (${check.outsideDeclared.join(', ')}).`
        : 'Its check failed.';
  return `${what} The step was undone. Nothing is different in ${change.sceneFileName}.`;
}

/** The Guard's after-check: counts, the Locked Set, declared against done, and what the Guard did about it. */
export function AfterCheckBlock({ change, restoreTo }: { change: Change; restoreTo: string | null }) {
  const check = change.afterCheck;
  if (!check) return null;
  const rows: { label: ReactNode; value: ReactNode }[] = [
    { label: 'Objects before', value: <span className="num">{check.objectsBefore.toLocaleString('en-GB')}</span> },
    { label: 'Objects after', value: <span className="num">{check.objectsAfter.toLocaleString('en-GB')}</span> },
    { label: 'Material assignments changed', value: <span className="num">{check.materialAssignmentsChanged}</span> },
    {
      label: 'Locked Set',
      value:
        check.lockedSet === 'unchanged' ? (
          <span className="after-check__ok">
            <Check size={13} strokeWidth={2.25} aria-hidden />
            Unchanged
          </span>
        ) : (
          <span className="tone-danger">
            Differs:{' '}
            {check.differing.map((d) => `${d.objectName} (${d.what})`).join(', ')}
          </span>
        ),
    },
    { label: 'Declared against done', value: declaredText(check) },
  ];
  return (
    <section className="after-check" aria-label="After-check" data-after-check={check.action}>
      <h4 className="label decision__section-title">After-check by the Guard</h4>
      {check.action === 'undone' && (
        <Notice tone="danger" title="Undone by the Guard">
          {undoneReason(change, check)}
        </Notice>
      )}
      {check.action === 'recovery-point-offered' && (
        <Notice
          tone="warning"
          title="Undo did not put the Locked Set back"
          actions={
            restoreTo ? (
              <Link className="text-link" to={restoreTo}>
                See the Recovery Point
              </Link>
            ) : undefined
          }
        >
          {names(check.differing)} {check.differing.length === 1 ? 'differs' : 'differ'} after this step. Restore the
          Recovery Point taken before it to put the scene back. Keep is not offered while the Locked Set differs.
        </Notice>
      )}
      <KeyValue rows={rows} />
    </section>
  );
}

/** How a reversed Change was reversed, in the record's words. */
export function reversedViaText(change: Change): string | null {
  if (change.state !== 'reversed') return null;
  switch (change.reversedVia) {
    case 'change-record':
      return 'From its Change Record';
    case 'recovery-point':
      return 'By a Recovery Point';
    case 'after-check':
      return 'Undone by the Guard after its check';
    default:
      return 'From its Change Record';
  }
}

