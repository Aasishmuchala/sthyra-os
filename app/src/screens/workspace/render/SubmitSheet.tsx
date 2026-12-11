// "Render cameras" (?submit=1): cameras, size and when; then the check that stops a doomed render and says why
// (the pre-render check, memory against the Pool, the frozen copy and the new folders, licences, the estimate);
// then the jobs as they entered the queue.

import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Camera } from 'lucide-react';
import type { Project, RenderInput, RenderJob, RenderPlan, Shot } from '../../../guard/types';
import { useGuardAction, useGuardQuery, type GuardQuery } from '../../../guard/react';
import { formatUsd, plural } from '../../../lib/format';
import {
  Button,
  Checkbox,
  EmptyState,
  KeyValue,
  Notice,
  QueryBoundary,
  SectionLabel,
  SegmentedControl,
  Select,
  Sheet,
  Skeleton,
  StatusDot,
  Steps,
  When,
} from '../../../components';
import {
  EXTRA_RESOLUTIONS,
  FROZEN_COPY,
  NO_CAMERA_REASON,
  NO_MACHINE_REASON,
  OWN_FOLDER,
  PRE_RENDER_NOT_PASSED,
  PRE_RENDER_REASON,
  SUBMIT_STEPS,
  WHEN_LINES,
  hoursText,
  pixelsOf,
  preRenderHref,
} from './renderText';
import './SubmitSheet.css';

type Step = 'cameras' | 'check' | 'sent';

interface CamerasData {
  cameras: string[];
  shots: Shot[];
  jobs: RenderJob[];
}

export function SubmitSheet({ project, onClose }: { project: Project; onClose: () => void }) {
  const data = useGuardQuery(
    async (g): Promise<CamerasData> => {
      const [cameras, shots, jobs] = await Promise.all([g.render.cameras(project.id), g.shots.list(project.id), g.render.jobs(project.id)]);
      return { cameras, shots, jobs };
    },
    [project.id],
    ['render', 'shots'],
  );
  const [step, setStep] = useState<Step>('cameras');
  const [ticked, setTicked] = useState<string[]>([]);
  const [resolution, setResolution] = useState<string | null>(null);
  const [when, setWhen] = useState<RenderInput['when']>('tonight');
  const [sent, setSent] = useState<RenderJob[]>([]);

  const resolutions = useMemo(() => {
    const own = [...(data.data?.shots ?? []).map((s) => s.resolution), ...(data.data?.jobs ?? []).map((j) => j.resolution)];
    return [...new Set([...own, ...EXTRA_RESOLUTIONS])].sort((a, b) => pixelsOf(a) - pixelsOf(b));
  }, [data.data]);
  const usual = useMemo(() => {
    const shots = [...(data.data?.shots ?? [])].sort((a, b) => b.renderedAt.localeCompare(a.renderedAt));
    return shots[0]?.resolution ?? resolutions[0] ?? '';
  }, [data.data, resolutions]);
  const size = resolution ?? usual;
  const input: RenderInput = { cameras: ticked, resolution: size, when };
  const key = JSON.stringify(input);

  // The plan is read only on the check step, and again whenever the queue or the scene's checks change.
  const checking = step === 'check';
  const planQuery = useGuardQuery((g) => (checking ? g.render.plan(project.id, input) : Promise.resolve(null)), [project.id, checking, key], ['render', 'scene']);
  const plan: GuardQuery<RenderPlan> = { ...planQuery, data: planQuery.state === 'loading' || planQuery.data === null ? undefined : planQuery.data };
  const submit = useGuardAction((g, value: RenderInput) => g.render.submit(project.id, value));

  const send = async () => {
    const jobs = await submit.run(input);
    if (!jobs) return;
    setSent(jobs);
    setStep('sent');
  };
  const back = () => {
    submit.clearError();
    setStep('cameras');
  };

  const sendReason = plan.data ? (!plan.data.preRender.passes ? PRE_RENDER_REASON : plan.data.eligible.length === 0 ? NO_MACHINE_REASON : null) : null;

  const footer =
    step === 'cameras' ? (
      <div className="render-submit__footer">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        {data.data && data.data.cameras.length > 0 && (
          <Button variant="primary" onClick={() => setStep('check')} disabledReason={ticked.length === 0 ? NO_CAMERA_REASON : null}>
            Check
          </Button>
        )}
      </div>
    ) : step === 'check' ? (
      <div className="render-submit__footer">
        <Button variant="ghost" onClick={back} disabled={submit.pending}>
          Back
        </Button>
        <Button variant="primary" onClick={send} pending={submit.pending} disabled={!plan.data} disabledReason={sendReason}>
          {`Send ${plural(input.cameras.length, 'camera')} to render`}
        </Button>
      </div>
    ) : (
      <div className="render-submit__footer">
        <Button variant="primary" onClick={onClose}>
          Done
        </Button>
      </div>
    );

  return (
    <Sheet open onClose={onClose} title="Render cameras" label={project.name} side="right" width={720} dataSheet="render-submit" footer={footer}>
      <div className="render-submit">
        <Steps label="Render cameras" steps={SUBMIT_STEPS} current={step} />
        {step === 'cameras' && (
          <QueryBoundary query={data} label="Loading the cameras" skeleton={<Skeleton lines={6} />}>
            {(d) =>
              d.cameras.length === 0 ? (
                <EmptyState
                  icon={Camera}
                  title="No cameras to render"
                  text={
                    project.attachedScene
                      ? 'The cameras of the Attached Scene appear here.'
                      : `${project.name} has no Attached Scene. Its cameras appear here once a scene is attached.`
                  }
                  action={
                    project.attachedScene ? undefined : (
                      <Link className="render-link" to={`/projects/${project.id}/chat?max=attach`}>
                        Attach an open scene
                      </Link>
                    )
                  }
                />
              ) : (
                <CamerasStep
                  data={d}
                  ticked={ticked}
                  onTick={setTicked}
                  resolutions={resolutions}
                  resolution={size}
                  onResolution={setResolution}
                  when={when}
                  onWhen={setWhen}
                />
              )
            }
          </QueryBoundary>
        )}
        {step === 'check' && (
          <>
            <QueryBoundary query={plan} label="Checking the render" skeleton={<Skeleton lines={8} />}>
              {(p) => <PlanView project={project} plan={p} input={input} />}
            </QueryBoundary>
            {submit.error && (
              <Notice tone="danger" title="The render was not sent" testId="submit-error">
                {submit.error.message}
              </Notice>
            )}
          </>
        )}
        {step === 'sent' && <SentStep jobs={sent} when={when} />}
      </div>
    </Sheet>
  );
}

interface CamerasStepProps {
  data: CamerasData;
  ticked: string[];
  onTick: (cameras: string[]) => void;
  resolutions: string[];
  resolution: string;
  onResolution: (resolution: string) => void;
  when: RenderInput['when'];
  onWhen: (when: RenderInput['when']) => void;
}

function CamerasStep({ data, ticked, onTick, resolutions, resolution, onResolution, when, onWhen }: CamerasStepProps) {
  const shotOf = new Map(data.shots.map((s) => [s.camera, s]));
  const all = ticked.length === data.cameras.length;
  const toggle = (camera: string, on: boolean) =>
    onTick(on ? [...ticked, camera].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })) : ticked.filter((c) => c !== camera));
  return (
    <>
      <fieldset className="render-submit__group">
        <div className="render-submit__legend-row">
          <legend className="render-submit__legend label">Cameras</legend>
          <span className="render-submit__count num">{ticked.length === 0 ? 'None ticked' : `${ticked.length} of ${data.cameras.length} ticked`}</span>
          <Button variant="ghost" size="sm" onClick={() => onTick(all ? [] : [...data.cameras])}>
            {all ? 'Clear' : 'Tick all'}
          </Button>
        </div>
        <ul className="render-cameras">
          {data.cameras.map((camera) => {
            const shot = shotOf.get(camera);
            return (
              <li key={camera} className="render-cameras__row">
                <Checkbox
                  label={`Camera ${camera}`}
                  checked={ticked.includes(camera)}
                  onChange={(on) => toggle(camera, on)}
                  description={
                    shot ? (
                      <span className="render-cameras__last">
                        Last rendered <When iso={shot.renderedAt} /> at <span className="num">{shot.resolution}</span>, from {shot.renderedFromScene}
                      </span>
                    ) : (
                      'Not rendered yet'
                    )
                  }
                />
              </li>
            );
          })}
        </ul>
      </fieldset>
      <div className="render-submit__options">
        <Select
          label="Resolution"
          value={resolution}
          onChange={onResolution}
          options={resolutions.map((r) => ({ value: r, label: r }))}
        />
        <div className="render-submit__when">
          <span className="render-submit__when-label" aria-hidden="true">
            When
          </span>
          <SegmentedControl
            label="When"
            options={[
              { value: 'now', label: 'Now' },
              { value: 'tonight', label: 'Tonight' },
            ]}
            value={when}
            onChange={onWhen}
          />
          <p className="render-submit__hint">{WHEN_LINES[when]}</p>
        </div>
      </div>
    </>
  );
}

function PlanView({ project, plan, input }: { project: Project; plan: RenderPlan; input: RenderInput }) {
  const scene = project.attachedScene?.fileName ?? 'the scene';
  return (
    <div className="render-plan">
      <section className="render-plan__section" aria-label="Pre-render check">
        <SectionLabel>Pre-render check</SectionLabel>
        {plan.preRender.passes ? (
          <p className="render-plan__line" data-testid="pre-render-passed">
            <StatusDot tone="ok" label="Passed" />
            <span className="tone-muted">
              Ran <When iso={plan.preRender.ranAt ?? ''} /> on {scene}
            </span>
          </p>
        ) : (
          <Notice
            tone="danger"
            title={PRE_RENDER_NOT_PASSED}
            testId="pre-render-not-passed"
            actions={
              <Link className="render-link" to={preRenderHref(project.id)}>
                Open the pre-render check
              </Link>
            }
          >
            {plan.preRender.ranAt ? (
              <>
                {plural(plan.preRender.openProblems, 'problem')} still open from the check <When iso={plan.preRender.ranAt} />. Fix or
                ignore {plan.preRender.openProblems === 1 ? 'it' : 'them'}, then come back.
              </>
            ) : (
              <>It has not been run on {scene} yet. A render is sent only once it passes.</>
            )}
          </Notice>
        )}
      </section>

      <section className="render-plan__section" aria-label="Memory">
        <SectionLabel>Memory</SectionLabel>
        <p className="render-plan__line">
          <span>
            This render needs about <span className="num">{plan.memoryNeedGb} GB</span> free on one workstation.
          </span>
          <span className="tone-muted">{plural(plan.eligible.length, 'workstation')} of the Pool qualify.</span>
        </p>
        <ul className="render-machines" aria-label="Workstations">
          {plan.eligible.map((w) => (
            <li key={w.workstationId} className="render-machines__row" data-qualifies="yes">
              <span className="render-machines__name">{w.name}</span>
              <StatusDot tone="ok" label="Qualifies" />
              <span className="render-machines__why tone-muted num">{w.memoryGb} GB</span>
            </li>
          ))}
          {plan.notEligible.map((w) => (
            <li key={w.workstationId} className="render-machines__row" data-qualifies="no">
              <span className="render-machines__name">{w.name}</span>
              <StatusDot tone="neutral" label="Does not qualify" />
              <span className="render-machines__why">{w.reason}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="render-plan__section" aria-label="Files">
        <SectionLabel>Files</SectionLabel>
        <KeyValue
          layout="stacked"
          rows={[
            { label: FROZEN_COPY, value: <code className="render-path">{plan.frozenCopy}</code> },
            {
              label: OWN_FOLDER,
              value: (
                <ul className="render-paths">
                  {plan.outputFolders.map((folder, i) => (
                    <li key={folder}>
                      <span className="render-paths__camera">{plan.cameras[i]}</span>
                      <code className="render-path">{folder}</code>
                    </li>
                  ))}
                </ul>
              ),
            },
          ]}
        />
      </section>

      <section className="render-plan__section" aria-label="Licences and estimate">
        <SectionLabel>Licences and estimate</SectionLabel>
        <KeyValue
          rows={[
            {
              label: 'Render licences',
              value: (
                <>
                  <span className="num">{plan.licences.needed}</span> at once. <span className="tone-muted">{plan.licences.note}</span>
                </>
              ),
            },
            {
              label: 'Estimate',
              value: (
                <>
                  About <span className="num">{hoursText(plan.estimate.hours)}</span> in all at <span className="num">{input.resolution}</span>,{' '}
                  {input.when === 'tonight' ? 'starting tonight' : 'starting now'}.
                </>
              ),
            },
            {
              label: 'AI spend',
              value:
                plan.estimate.perImageCents > 0 ? (
                  <>
                    <span className="num">{formatUsd(plan.estimate.perImageCents)}</span> per image
                  </>
                ) : (
                  'None. The Pool is the studio’s own workstations.'
                ),
            },
          ]}
        />
      </section>
    </div>
  );
}

function SentStep({ jobs, when }: { jobs: RenderJob[]; when: RenderInput['when'] }) {
  return (
    <div className="render-plan">
      <Notice tone="info" title={`${plural(jobs.length, 'job')} in the queue`}>
        {WHEN_LINES[when]} Each job is in the queue below with its own folder.
      </Notice>
      <ul className="render-sent" aria-label="Jobs sent">
        {jobs.map((job) => (
          <li key={job.id} className="render-sent__row">
            <span className="render-sent__camera">Camera {job.camera}</span>
            <span className="num tone-muted">{job.id}</span>
            <StatusDot tone="neutral" label="Queued" />
          </li>
        ))}
      </ul>
    </div>
  );
}
