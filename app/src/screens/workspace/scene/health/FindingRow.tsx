// One finding of a scene check: its weight, what was found, the objects, its state, and one fix at a time.

import { useState } from 'react';
import { Link } from 'react-router';
import { Wrench } from 'lucide-react';
import type { Finding, Refusal } from '../../../../guard/types';
import { useGuardAction } from '../../../../guard/react';
import { archivedSentence } from '../../../../guard/labels';
import { useProject } from '../../../../shell/WorkspaceLayout';
import { formatCount } from '../../../../lib/format';
import { Button, LevelTag, Notice, StatusDot, Tag, useToast } from '../../../../components';
import { findingStateLabels, firstNames, severityLabels, severityTones } from './sceneText';

export interface FindingRowProps {
  finding: Finding;
  projectId: string;
  /** Why a fix cannot be sent now, or null. */
  blocked: string | null | undefined;
  onIgnore: (finding: Finding) => void;
}

const STATE_TONES = { open: 'neutral', 'fix-waiting': 'accent', fixed: 'ok', ignored: 'neutral' } as const;

export function FindingRow({ finding, projectId, blocked, onIgnore }: FindingRowProps) {
  const project = useProject();
  // Ignoring writes to the record, which an archived Project refuses.
  const archived = project.archived ? archivedSentence(project.name) : null;
  const toast = useToast();
  const fix = useGuardAction((g) => g.scene.fix(finding.id));
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const { names, more } = firstNames(finding.objectNames);
  const changeLink = finding.changeId ? `/projects/${projectId}/chat?change=${finding.changeId}` : null;
  const open = finding.state === 'open';

  const sendFix = async () => {
    setRefusal(null);
    const outcome = await fix.run();
    if (!outcome) return;
    if (outcome.status === 'refused') setRefusal(outcome.refusal);
    else if (outcome.status === 'awaiting-decision') toast.show('The fix is waiting for your approval in Chat.', 'ok');
    else if (outcome.status === 'applied-under-standing-approval') toast.show('Applied under your Standing Approval.', 'ok');
  };

  return (
    <li className={`finding finding--${finding.state}`} data-finding-id={finding.id} aria-label={finding.title}>
      <span className="finding__weight">
        <StatusDot tone={severityTones[finding.severity]} label={severityLabels[finding.severity]} />
      </span>
      <div className="finding__body">
        <div className="finding__head">
          <p className="finding__title">{finding.title}</p>
          {!open && (
            <Tag tone={STATE_TONES[finding.state]} className="finding__state">
              {findingStateLabels[finding.state]}
            </Tag>
          )}
        </div>
        <p className="finding__detail">{finding.detail}</p>
        {finding.objectNames.length > 0 && (
          <p className="finding__objects">
            {names}
            {more > 0 && <span className="tone-muted"> and {formatCount(more)} more</span>}
          </p>
        )}

        {finding.state === 'ignored' && finding.ignoredNote && (
          <p className="finding__note">
            <span className="tone-muted">Ignored: </span>
            {finding.ignoredNote}
          </p>
        )}
        {finding.state === 'fix-waiting' && changeLink && (
          <p className="finding__link">
            <Link className="text-link" to={changeLink}>
              Review the Change
            </Link>
          </p>
        )}
        {finding.state === 'fixed' && changeLink && (
          <p className="finding__link">
            <Link className="text-link" to={changeLink}>
              See the Change that fixed it
            </Link>
          </p>
        )}

        {open && (
          <div className="finding__actions">
            {finding.fix && (
              <div className="finding__fix">
                <Button size="sm" variant="secondary" icon={Wrench} pending={fix.pending} disabledReason={blocked ?? null} onClick={sendFix}>
                  {finding.fix.label}
                </Button>
                <LevelTag level={finding.fix.level} />
                {finding.fix.extensionName && <span className="finding__through">through {finding.fix.extensionName}</span>}
              </div>
            )}
            <Button size="sm" variant="ghost" disabledReason={archived} onClick={() => onIgnore(finding)}>
              Ignore
            </Button>
          </div>
        )}

        {refusal && (
          <Notice tone="danger" title="Refused by the Guard" className="finding__refusal">
            {refusal.reason}
          </Notice>
        )}
        {fix.error && (
          <Notice tone="danger" className="finding__refusal">
            {fix.error.message}
          </Notice>
        )}
      </div>
    </li>
  );
}
