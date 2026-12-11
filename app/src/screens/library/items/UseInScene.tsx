import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Boxes, Paintbrush } from 'lucide-react';
import type { LibraryItemDetail, Project, RequestOutcome } from '../../../guard/types';
import { useGuardAction, useGuardQuery } from '../../../guard/react';
import { Button, EmptyState, KeyValue, Notice, QueryBoundary, SectionLabel, SegmentedControl, Select, Skeleton } from '../../../components';
import { PLACED_LINE, cannotUseReason, selectionText } from './itemsText';

type Placing = 'background' | 'foreground';

const PLACING_OPTIONS: { value: Placing; label: string }[] = [
  { value: 'background', label: 'Background' },
  { value: 'foreground', label: 'Foreground' },
];

/** Use a Library item in a Project's Attached Scene: apply a material to the selection, or place an asset. */
export function UseInScene({ item }: { item: LibraryItemDetail }) {
  const projects = useGuardQuery((g) => g.projects.list(), [], ['projects', 'max']);
  return (
    <section className="item-section use-in-scene" aria-label="Use in a scene">
      <SectionLabel as="h3">Use in a scene</SectionLabel>
      <QueryBoundary query={projects} label="Loading the Projects" skeleton={<Skeleton height={64} />}>
        {(list) => <UseInSceneForm item={item} projects={list.filter((p) => !p.archived)} />}
      </QueryBoundary>
    </section>
  );
}

function UseInSceneForm({ item, projects }: { item: LibraryItemDetail; projects: Project[] }) {
  const usable = projects.filter((p) => cannotUseReason(p) === null);
  const blocked = projects.filter((p) => cannotUseReason(p) !== null);
  const [projectId, setProjectId] = useState<string>(usable[0]?.id ?? '');
  const [placing, setPlacing] = useState<Placing>('background');
  const [outcome, setOutcome] = useState<{ projectId: string; result: RequestOutcome } | null>(null);
  const use = useGuardAction((g, id: string, project: string, where: Placing) => g.library.useInScene(id, project, { placing: where }));

  // A new choice starts without the last answer.
  useEffect(() => {
    setOutcome(null);
    use.clearError();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, placing, item.id]);

  if (usable.length === 0) {
    return (
      <EmptyState
        size="sm"
        icon={Boxes}
        title="No Project has an Attached Scene"
        text="Attach an open 3ds Max scene in a Project's Max panel, and that Project can be chosen here."
      />
    );
  }

  const project = usable.find((p) => p.id === projectId) ?? usable[0];
  const scene = project.attachedScene!.fileName;
  const material = item.kind === 'material';

  const run = async () => {
    const result = await use.run(item.id, project.id, placing);
    if (result) setOutcome({ projectId: project.id, result });
  };

  return (
    <div className="use-in-scene__form">
      <Select
        label="Project"
        value={project.id}
        onChange={setProjectId}
        options={projects.map((p) => ({
          value: p.id,
          label: cannotUseReason(p) ? `${p.name} · no Attached Scene` : `${p.name} · ${p.attachedScene!.fileName}`,
          disabled: cannotUseReason(p) !== null,
        }))}
        hint={blocked.length > 0 ? blocked.map((p) => `${cannotUseReason(p)} It cannot be chosen.`).join(' ') : undefined}
      />

      {material ? (
        <MaterialAction projectId={project.id} scene={scene} pending={use.pending} onApply={() => void run()} />
      ) : (
        <div className="use-in-scene__row">
          <SegmentedControl label="Placing" showLabel size="sm" options={PLACING_OPTIONS} value={placing} onChange={setPlacing} />
          <Button variant="primary" icon={Boxes} pending={use.pending} onClick={() => void run()}>
            Place in {scene}
          </Button>
        </div>
      )}

      {use.error && (
        <Notice tone="danger" title="Refused by the Guard" testId="use-in-scene-error">
          {use.error.message}
        </Notice>
      )}
      {outcome && outcome.projectId === project.id && <OutcomeNotice projectId={project.id} outcome={outcome.result} />}
    </div>
  );
}

function MaterialAction({ projectId, scene, pending, onApply }: { projectId: string; scene: string; pending: boolean; onApply: () => void }) {
  const status = useGuardQuery((g) => g.max.status(projectId), [projectId], ['max']);
  const selection = status.data?.selection;
  const nothing = selection ? selection.count === 0 : false;
  return (
    <div className="use-in-scene__material">
      <p className="use-in-scene__selection" aria-live="polite">
        {selection ? selectionText(selection.count, selection.names) : 'Reading the selection…'}
      </p>
      <Button
        variant="primary"
        icon={Paintbrush}
        pending={pending}
        disabled={!selection}
        disabledReason={nothing ? `Nothing is selected in ${scene}.` : null}
        onClick={onApply}
      >
        Apply to the selection in {scene}
      </Button>
    </div>
  );
}

function OutcomeNotice({ projectId, outcome }: { projectId: string; outcome: RequestOutcome }) {
  switch (outcome.status) {
    case 'awaiting-decision':
    case 'applied-under-standing-approval':
      return (
        <Notice tone="info" title={outcome.status === 'awaiting-decision' ? 'A Change waits for your approval' : 'Applied under your Standing Approval'} testId="use-in-scene-outcome">
          <Link className="text-link" to={`/projects/${projectId}/chat?change=${outcome.changeId}`}>
            Review the Change
          </Link>
        </Notice>
      );
    case 'done':
      return (
        <Notice tone="info" title={PLACED_LINE} testId="use-in-scene-outcome">
          <KeyValue rows={outcome.rows.map((r) => ({ label: r.label, value: r.value }))} />
        </Notice>
      );
    case 'refused':
      return (
        <Notice tone="danger" title="Refused by the Guard" testId="use-in-scene-outcome">
          {outcome.refusal.reason}
        </Notice>
      );
    default:
      return null;
  }
}
