// A Workflow's steps as an ordered list: the sentence, the Role, the level, a paid step, and a mark on every
// approval point.

import { Hand } from 'lucide-react';
import type { WorkflowDraftStep, WorkflowStep } from '../../guard/types';
import { LevelTag, RoleTag, Tag } from '../../components';

export function WorkflowSteps({ steps, label = 'Steps' }: { steps: (WorkflowStep | WorkflowDraftStep)[]; label?: string }) {
  return (
    <ol className="wf-steps" aria-label={label}>
      {steps.map((step) => (
        <li key={step.n} className={`wf-steps__item${step.approvalPoint ? ' wf-steps__item--stop' : ''}`} data-step={step.n}>
          <span className="wf-steps__n num">{step.n}</span>
          <div className="wf-steps__body">
            <span className="wf-steps__text">{step.text}</span>
            <span className="wf-steps__meta">
              <RoleTag role={step.role} />
              <LevelTag level={step.level} />
              {step.paid && <Tag>Paid step, quoted first</Tag>}
              {step.approvalPoint && (
                <Tag tone="warning" icon={Hand}>
                  Stops for your approval
                </Tag>
              )}
            </span>
          </div>
        </li>
      ))}
    </ol>
  );
}
