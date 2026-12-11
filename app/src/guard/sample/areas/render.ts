// Render (T9), on member `render`: sending cameras to the Pool, one job's attempts and V-Ray messages, outputs by
// camera, the Rendering Role's settings advice and Vantage.
// A render is sent only once the Attached Scene's latest pre-render check passes (it reads `scene.checks`), only to
// workstations with enough free memory, from a frozen copy of the scene, into a new folder per job. Settings advice
// goes through `k.submit` as a Change. The render manager is not connected: the sample keeps the queue itself.

import type { RenderAreaMethods } from '../../client';
import type {
  CameraOutputs,
  PoolWorkstation,
  Project,
  RenderInput,
  RenderJob,
  RenderJobDetail,
  RenderPlan,
  SceneCheck,
  VantageState,
} from '../../types';
import type { Kernel } from '../kernel';
import {
  CAMERA_HOURS,
  CAMERA_MEMORY,
  DEFAULT_ADVICE,
  DEFAULT_HOURS,
  DEFAULT_MEMORY_GB,
  DEFAULT_RESOLUTIONS,
  LICENCE_NOTE,
  RESOLUTIONS,
  SEEDED_ATTEMPTS,
  SEEDED_MESSAGES,
  SETTINGS_ADVICE,
  VANTAGE_NOTE,
  VANTAGE_VERSION,
} from '../data/renderExtra';

interface RenderArea {
  /** The number of the next job. */
  nextJob: number;
  /** The frozen copy each job sent from here renders from. */
  frozen: Record<string, string>;
  /** Per Project: the settings advice Change still waiting, if any. */
  advice: Record<string, string>;
  /** Per Project: whether the Vantage live link was started. */
  vantage: Record<string, boolean>;
}

const jobNumber = (id: string) => Number(/(\d+)$/.exec(id)?.[1] ?? 0);
const jobId = (n: number) => `job-${String(n).padStart(4, '0')}`;
const stemOf = (fileName: string) => fileName.replace(/\.max$/i, '');
const byCamera = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });

/** Width times height of "5120 × 2880" (or with an x), or null. */
function pixels(resolution: string): number | null {
  const m = /^\s*(\d{3,5})\s*[×xX]\s*(\d{3,5})\s*$/.exec(resolution ?? '');
  return m ? Number(m[1]) * Number(m[2]) : null;
}

function clock(iso: string, minutesLater: number): string {
  const d = new Date(new Date(iso).getTime() + minutesLater * 60_000);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function sentence(text: string): string {
  const t = text.trim();
  return /[.!?]$/.test(t) ? t : `${t}.`;
}

export function createRender(k: Kernel): RenderAreaMethods {
  const area = () =>
    k.area<RenderArea>('render', () => ({
      nextJob: k.state.renderJobs.reduce((max, j) => Math.max(max, jobNumber(j.id)), 0) + 1,
      frozen: {},
      advice: {},
      vantage: {},
    }));

  const camerasOf = (projectId: string): string[] => {
    const names = new Set<string>();
    for (const s of k.state.shots) if (s.projectId === projectId) names.add(s.camera);
    for (const j of k.state.renderJobs) if (j.projectId === projectId) names.add(j.camera);
    return [...names].sort(byCamera);
  };

  const folderOf = (project: Project, id: string) => `${project.folder}\\Renders\\${id}\\`;
  const frozenName = (project: Project, sceneFileName: string, n: number) =>
    `${project.folder}\\Renders\\_frozen\\${stemOf(sceneFileName)}_frozen_${String(n).padStart(4, '0')}.max`;

  /** The scene the render would come from; a Project without one cannot render. */
  const sceneOf = (project: Project) => {
    if (!project.attachedScene) {
      k.fail('invalid-state', `${project.name} has no Attached Scene. Attach the scene to render first, then send its cameras.`);
    }
    return project.attachedScene!;
  };

  const validate = (project: Project, input: RenderInput) => {
    const cameras = input?.cameras ?? [];
    if (cameras.length === 0) k.fail('invalid-input', 'Tick at least one camera.');
    const scene = sceneOf(project);
    const known = camerasOf(project.id);
    const unknown = cameras.filter((c) => !known.includes(c));
    if (unknown.length > 0) k.fail('invalid-input', `${unknown.join(', ')} is not a camera in ${scene.fileName}.`);
    if (pixels(input.resolution) === null) k.fail('invalid-input', 'Choose a resolution.');
    if (input.when !== 'now' && input.when !== 'tonight') k.fail('invalid-input', 'Choose Now or Tonight.');
    return { cameras: [...new Set(cameras)].sort(byCamera), scene };
  };

  /** How much larger than the Project's usual size this render is, by pixels. */
  const sizeFactor = (projectId: string, resolution: string) => {
    const base = pixels((RESOLUTIONS[projectId] ?? DEFAULT_RESOLUTIONS)[0]) ?? 1;
    return (pixels(resolution) ?? base) / base;
  };

  /** Geometry and textures dominate a render's memory; the frame buffer grows with the size. */
  const memoryFor = (projectId: string, camera: string, resolution: string) =>
    Math.round((CAMERA_MEMORY[projectId]?.[camera] ?? DEFAULT_MEMORY_GB) * (0.75 + 0.25 * sizeFactor(projectId, resolution)));

  const hoursFor = (projectId: string, camera: string, resolution: string) =>
    (CAMERA_HOURS[projectId]?.[camera] ?? DEFAULT_HOURS) * sizeFactor(projectId, resolution);

  const reasonNotEligible = (ws: PoolWorkstation, need: number): string | null => {
    const note = ws.note ? ` ${sentence(ws.note)}` : '';
    if (ws.state === 'offline') return `Offline.${note}`;
    if (ws.state === 'taken-back') return `Taken back by ${ws.artist}.${note}`;
    const free = ws.memoryGb - (ws.memoryUsedGb ?? 0);
    if (free >= need) return null;
    const busy = ws.currentJobId ? k.state.renderJobs.find((j) => j.id === ws.currentJobId) : undefined;
    const doing = busy ? `Rendering camera ${busy.camera}: ` : '';
    return `${doing}${free} GB free, this render needs ${need} GB.`;
  };

  /** The Attached Scene's latest pre-render check, read through `scene.checks`. */
  const preRenderOf = (checks: SceneCheck[], sceneFileName: string): RenderPlan['preRender'] => {
    const check = checks.find((c) => c.kind === 'pre-render' && c.sceneFileName === sceneFileName);
    if (!check) return { ranAt: null, passes: false, openProblems: 0 };
    const openProblems = check.findings.filter((f) => f.severity === 'problem' && (f.state === 'open' || f.state === 'fix-waiting')).length;
    return { ranAt: check.ranAt, passes: check.passes, openProblems };
  };

  const planFor = (project: Project, input: RenderInput, checks: SceneCheck[]): RenderPlan => {
    const { cameras, scene } = validate(project, input);
    const memoryNeedGb = Math.max(...cameras.map((c) => memoryFor(project.id, c, input.resolution)));
    const eligible: RenderPlan['eligible'] = [];
    const notEligible: RenderPlan['notEligible'] = [];
    for (const ws of k.state.pool) {
      const reason = reasonNotEligible(ws, memoryNeedGb);
      if (reason) notEligible.push({ workstationId: ws.id, name: ws.name, reason });
      else eligible.push({ workstationId: ws.id, name: ws.name, memoryGb: ws.memoryGb });
    }
    const first = area().nextJob;
    const hours = cameras.reduce((sum, c) => sum + hoursFor(project.id, c, input.resolution), 0);
    return {
      cameras,
      memoryNeedGb,
      eligible,
      notEligible,
      preRender: preRenderOf(checks, scene.fileName),
      frozenCopy: frozenName(project, scene.fileName, first),
      outputFolders: cameras.map((_, i) => folderOf(project, jobId(first + i))),
      licences: { needed: Math.min(cameras.length, eligible.length), note: LICENCE_NOTE },
      estimate: { hours: Math.round(hours * 2) / 2, perImageCents: 0 },
    };
  };

  const attemptLines = (job: RenderJob): RenderJobDetail['attemptLines'] => {
    const seeded = SEEDED_ATTEMPTS[job.id] ?? [];
    const ws = job.workstationId ? k.state.pool.find((w) => w.id === job.workstationId)?.name : undefined;
    const lines: RenderJobDetail['attemptLines'] = [];
    for (let n = 1; n <= job.attempts; n += 1) {
      const known = seeded[n - 1];
      if (n < job.attempts) {
        lines.push(known ?? { n, workstation: 'Not recorded', outcome: 'failed', reason: null });
      } else if (known && known.outcome === job.state) {
        lines.push(known);
      } else {
        lines.push({ n, workstation: ws ?? 'Not assigned yet', outcome: job.state, reason: job.failure });
      }
    }
    return lines;
  };

  const messagesOf = (job: RenderJob): string[] => {
    const seeded = SEEDED_MESSAGES[job.id];
    if (seeded) return seeded.map(([minutes, line]) => `[${clock(job.submittedAt, minutes)}] ${line}`);
    if (job.state === 'failed' && job.failure) return [`error: ${job.failure}`];
    if (job.state === 'done') return ['Frame saved', 'Render finished'];
    return [];
  };

  const vantageView = (project: Project): VantageState => {
    const started = area().vantage[project.id] === true;
    const note = started
      ? VANTAGE_NOTE
      : project.attachedScene
        ? `Not started. Vantage shows ${project.attachedScene.fileName} as it changes, beside 3ds Max.`
        : `${project.name} has no Attached Scene. Attach one to review it live.`;
    return { installed: true, version: VANTAGE_VERSION, liveLink: started ? 'started' : 'not-started', note };
  };

  return {
    cameras: (projectId) =>
      k.reply(() => {
        k.project(projectId);
        return camerasOf(projectId);
      }),

    plan: async (projectId, input) => {
      const checks = await k.guard().scene.checks(projectId);
      return k.reply(() => planFor(k.project(projectId), input, checks));
    },

    submit: async (projectId, input) => {
      const checks = await k.guard().scene.checks(projectId);
      return k.reply(() => {
        const project = k.requireNotArchived(projectId);
        const plan = planFor(project, input, checks);
        const scene = project.attachedScene!;
        if (!plan.preRender.passes) {
          k.fail(
            'pre-render-check-needed',
            plan.preRender.ranAt
              ? `The pre-render check of ${scene.fileName} has not passed: settle its open problem first.`
              : `Run the pre-render check of ${scene.fileName} first. A render is sent only once it passes.`,
          );
        }
        if (plan.eligible.length === 0) {
          k.fail(
            'no-machine-with-enough-memory',
            `No workstation in the Pool has ${plan.memoryNeedGb} GB free for this render. Choose a smaller size, or wait for a workstation.`,
          );
        }
        const a = area();
        const person = k.person();
        const first = a.nextJob;
        const jobs: RenderJob[] = plan.cameras.map((camera, i) => {
          const id = jobId(first + i);
          a.frozen[id] = plan.frozenCopy;
          return {
            id,
            projectId,
            camera,
            sceneFileName: scene.fileName,
            resolution: input.resolution.trim(),
            state: 'queued',
            progress: 0,
            workstationId: null,
            submittedBy: person.name,
            submittedAt: k.now(),
            etaMinutes: null,
            memoryNeedGb: memoryFor(projectId, camera, input.resolution),
            attempts: 1,
            failure: null,
            output: null,
          };
        });
        a.nextJob = first + jobs.length;
        k.state.renderJobs.push(...jobs);
        const count = jobs.length === 1 ? 'one camera' : `${jobs.length} cameras`;
        k.store.appendHistory({
          projectId,
          kind: 'request',
          summary: `${person.name} sent ${count} to render ${input.when === 'tonight' ? 'tonight' : 'now'} (${plan.cameras.join(', ')}, ${input.resolution.trim()}), from a frozen copy of ${scene.fileName}, each into a new folder.`,
          person: person.name,
          role: 'rendering',
        });
        k.touch(projectId, `Sent ${count} to render`);
        k.store.emit(['render', 'history'], projectId);
        return jobs;
      });
    },

    job: (id) =>
      k.reply((): RenderJobDetail => {
        const job = k.state.renderJobs.find((j) => j.id === id);
        if (!job) k.fail('not-found', `There is no render job ${id}.`);
        const j = job!;
        const project = k.project(j.projectId);
        return {
          ...j,
          folder: folderOf(project, j.id),
          frozenCopy: area().frozen[j.id] ?? frozenName(project, j.sceneFileName, jobNumber(j.id)),
          attemptLines: attemptLines(j),
          messages: messagesOf(j),
        };
      }),

    outputs: async (projectId) => {
      const shots = await k.reply(() => {
        k.project(projectId);
        return k.state.shots.filter((s) => s.projectId === projectId).sort((a, b) => byCamera(a.camera, b.camera));
      });
      const guard = k.guard();
      const renders = await Promise.all(shots.map((s) => guard.shots.renders(s.id)));
      const finished = k.state.renderJobs.filter((j) => j.projectId === projectId && j.state === 'done' && j.output);
      return shots
        .map((s, i): CameraOutputs => {
          const versions = [...renders[i]].sort((a, b) => b.version - a.version);
          const job = finished.filter((j) => j.camera === s.camera).sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))[0];
          return {
            camera: s.camera,
            versions: versions.map((v, n) => ({
              version: v.version,
              fileName: v.fileName,
              renderedAt: v.renderedAt,
              jobId: n === 0 && job ? job.id : null,
              media: v.media,
            })),
          };
        })
        .filter((o) => o.versions.length > 0);
    },

    adviseSettings: (projectId) =>
      k.reply(() => {
        k.project(projectId);
        const a = area();
        const waiting = k.state.changes.find((c) => c.id === a.advice[projectId] && c.state === 'awaiting-approval');
        if (waiting) return { status: 'awaiting-decision' as const, changeId: waiting.id };
        const advice = SETTINGS_ADVICE[projectId] ?? DEFAULT_ADVICE;
        const outcome = k.submit({
          projectId,
          role: 'rendering',
          requestKind: 'typed-action',
          action: 'render-settings.change',
          groupName: 'Render settings',
          values: {
            title: 'Render settings advice from the Rendering Role',
            property: advice.items[0].property,
            value: advice.items[0].after,
          },
        });
        if (outcome.status === 'awaiting-decision' || outcome.status === 'applied-under-standing-approval') {
          const change = k.change(outcome.changeId);
          change.items = advice.items.map((item) => ({
            objectId: 'render-settings',
            objectName: 'Render settings',
            property: item.property,
            before: item.before,
            after: item.after,
            locked: false,
          }));
          a.advice[projectId] = change.id;
          k.say(projectId, { kind: 'role', role: 'rendering' }, [
            { type: 'text', text: advice.why },
            { type: 'change', changeId: change.id },
          ]);
          k.store.emit(['changes', 'conversation', 'render'], projectId);
        }
        return outcome;
      }),

    vantage: (projectId) => k.reply(() => vantageView(k.project(projectId))),

    openVantage: (projectId) =>
      k.reply(() => {
        const project = k.requireNotArchived(projectId);
        const scene = sceneOf(project);
        k.requireMax(projectId);
        const a = area();
        if (!a.vantage[projectId]) {
          a.vantage[projectId] = true;
          k.store.appendHistory({
            projectId,
            kind: 'request',
            summary: `${k.person().name} opened Vantage for live review of ${scene.fileName}.`,
            person: k.person().name,
          });
          k.store.emit(['render', 'history'], projectId);
        }
        return vantageView(project);
      }),
  };
}
