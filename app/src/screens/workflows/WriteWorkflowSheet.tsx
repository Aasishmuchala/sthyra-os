// "Write a Workflow" (`?new=1`): one sentence, then the drafted steps with every approval point marked, a name,
// and Save. The Guard drafts and checks; nothing runs until the Workflow is run on a Project.

import { useState } from 'react';
import { ListOrdered } from 'lucide-react';
import type { WorkflowDraft } from '../../guard/types';
import { useGuardAction } from '../../guard/react';
import { Button, EmptyState, Notice, Sheet, Skeleton, TextArea, TextField, useToast } from '../../components';
import { WorkflowSteps } from './WorkflowSteps';
import { DRAFT_FIRST, EVERY_CHANGE_STOPS, NAME_FIRST, NO_CANVAS, SAMPLE_DRAFT, SENTENCE_FIRST } from './workflowsText';

interface WriteWorkflowSheetProps {
  onClose: () => void;
  onSaved: (workflowId: string) => void;
}

export function WriteWorkflowSheet({ onClose, onSaved }: WriteWorkflowSheetProps) {
  const toast = useToast();
  const [sentence, setSentence] = useState('');
  const [draft, setDraft] = useState<WorkflowDraft | null>(null);
  const [name, setName] = useState('');
  const drafting = useGuardAction((g, text: string) => g.workflows.draft(text));
  const saving = useGuardAction((g, value: WorkflowDraft) => g.workflows.save(value));

  const makeDraft = async () => {
    const result = await drafting.run(sentence);
    if (!result) return;
    setDraft(result);
    setName(result.name);
    saving.clearError();
  };

  const save = async () => {
    if (!draft) return;
    const saved = await saving.run({ ...draft, name });
    if (!saved) return;
    toast.show(`Saved the Workflow "${saved.name}".`, 'ok');
    onSaved(saved.id);
  };

  const saveReason = saving.pending ? null : !draft ? DRAFT_FIRST : name.trim() === '' ? NAME_FIRST : null;

  return (
    <Sheet
      open
      onClose={onClose}
      title="Write a Workflow"
      label="Workflows"
      side="right"
      width={600}
      dataSheet="write-workflow"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void save()} pending={saving.pending} disabledReason={saveReason}>
            Save
          </Button>
        </>
      }
    >
      <div className="wf-sheet">
        <div className="wf-write__sentence">
          <TextArea
            label="What should it do?"
            hint="One sentence. The Guard drafts the steps from it."
            value={sentence}
            onChange={setSentence}
            rows={2}
            data-autofocus
          />
          <div>
            <Button
              variant="secondary"
              icon={ListOrdered}
              pending={drafting.pending}
              disabledReason={sentence.trim() === '' && !drafting.pending ? SENTENCE_FIRST : null}
              onClick={() => void makeDraft()}
            >
              {draft ? 'Draft again' : 'Draft the steps'}
            </Button>
          </div>
        </div>

        {drafting.error && (
          <Notice tone="danger" title="The steps could not be drafted">
            {drafting.error.message}
          </Notice>
        )}

        {drafting.pending ? (
          <div aria-busy="true">
            <span className="sr-only">Drafting the steps</span>
            <Skeleton lines={4} />
          </div>
        ) : draft ? (
          <>
            <section className="wf-sheet__section" aria-label="Drafted steps">
              <h3 className="label">Drafted steps</h3>
              <WorkflowSteps steps={draft.steps} label="Drafted steps" />
              <ul className="wf-rules">
                <li>{EVERY_CHANGE_STOPS}</li>
                <li>{NO_CANVAS}</li>
                <li>{SAMPLE_DRAFT}</li>
              </ul>
            </section>
            <TextField label="Name" value={name} onChange={setName} />
            {saving.error && (
              <p className="tone-danger wf-sheet__error" role="alert">
                {saving.error.message}
              </p>
            )}
          </>
        ) : (
          !drafting.error && (
            <EmptyState
              size="sm"
              title="The drafted steps appear here"
              text="Write a sentence, then draft. Nothing runs until you run the Workflow on a Project."
            />
          )
        )}
      </div>
    </Sheet>
  );
}
