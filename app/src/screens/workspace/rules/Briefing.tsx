// What the AI is told at the start of a session: written by the Guard from History, read-only here.

import { Link } from 'react-router';
import type { Project, SessionBriefing } from '../../../guard/types';
import { useGuardQuery } from '../../../guard/react';
import { KeyValue, Panel, QueryBoundary, SettingTag, Skeleton } from '../../../components';

export const BRIEFING_TITLE = 'What the AI is told at the start of a session';
export const WRITTEN_BY_GUARD = 'Written by the Guard from History. It cannot be edited here.';

function ChangeLines({ projectId, label, lines }: { projectId: string; label: string; lines: SessionBriefing['kept'] }) {
  return (
    <section className="briefing__group" aria-label={label}>
      <h4 className="briefing__group-title">
        {label} <span className="briefing__count num">{lines.length}</span>
      </h4>
      {lines.length === 0 ? (
        <p className="tone-muted briefing__none">None yet.</p>
      ) : (
        <ul className="briefing__changes">
          {lines.map((line) => (
            <li key={line.changeId} data-change-id={line.changeId}>
              <Link className="text-link num" to={`/projects/${projectId}/chat?change=${line.changeId}`}>
                {line.changeId}
              </Link>
              <span>{line.text}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function Briefing({ project }: { project: Project }) {
  const briefing = useGuardQuery((g) => g.rules.briefing(project.id), [project.id], ['rules', 'changes', 'locked-set', 'scene', 'projects']);
  return (
    <Panel title={BRIEFING_TITLE} collapsible defaultOpen={false} className="briefing">
      <QueryBoundary query={briefing} label="Loading the session briefing" skeleton={<Skeleton lines={6} />}>
        {(b) => (
          <div className="briefing__body" data-testid="briefing">
            <p className="briefing__written">{WRITTEN_BY_GUARD}</p>
            <KeyValue
              rows={[
                { label: 'Who and where', value: b.identity },
                { label: 'Project setting', value: <SettingTag setting={b.setting} /> },
                { label: 'Scene', value: b.sceneSummary ?? <span className="tone-muted">No Attached Scene.</span> },
              ]}
            />
            <div className="briefing__columns">
              <section className="briefing__group" aria-label="Standing Rules told to the AI">
                <h4 className="briefing__group-title">
                  Standing Rules <span className="briefing__count num">{b.rules.length}</span>
                </h4>
                {b.rules.length === 0 ? (
                  <p className="tone-muted briefing__none">No confirmed Standing Rules.</p>
                ) : (
                  <ol className="briefing__rules">
                    {b.rules.map((rule) => (
                      <li key={rule}>{rule}</li>
                    ))}
                  </ol>
                )}
              </section>
              <ChangeLines projectId={project.id} label="Kept" lines={b.kept} />
              <ChangeLines projectId={project.id} label="Reversed" lines={b.reversed} />
            </div>
          </div>
        )}
      </QueryBoundary>
    </Panel>
  );
}
