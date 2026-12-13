// The sample Guard: an in-memory implementation of GuardClient and GuardTools, on sample data.
// This file only assembles it: the kernel and the core rules live in kernel.ts and core/, each leaf area in areas/.

import type { SampleGuard, SampleGuardOptions } from '../client';
import { GuardError, type ActionRequest } from '../types';
import { Store, clone, type State } from './store';
import { aiSideCopy, requestShapeProblem } from './rules';
import { makeClock } from './data/clock';
import { seedHistory } from './data/history';
import { seedState } from './seed';
import { createCore, type Core } from './kernel';
import { installSubmit } from './core/submit';
import { createDecisions } from './core/decisions';
import { createConversation } from './core/conversation';
import { createMaxArea } from './core/max';
import { createRecovery } from './core/recovery';
import { registerFreeScripts } from './core/freeScript';
import { createLockedSet, createSceneTable } from './core/lockedSet';
import { createProjects as createCoreProjects } from './core/projects';
import { createSettings } from './core/settings';
import { createStudio } from './core/studio';
import { createProposals } from './areas/proposals';
import { createSceneHealth } from './areas/sceneHealth';
import { createSceneVersions } from './areas/sceneVersions';
import { createShots } from './areas/shots';
import { createPictures } from './areas/pictures';
import { createFilm } from './areas/film';
import { createRender } from './areas/render';
import { createLibrarySources } from './areas/librarySources';
import { createLibraryItems } from './areas/libraryItems';
import { createHubDetails } from './areas/hubDetails';
import { createWorkflows } from './areas/workflows';
import { createSetup } from './areas/setup';
import { createProjects } from './areas/projects';
import { createDelivery } from './areas/delivery';

export type { SampleGuard, SampleGuardOptions } from '../client';

/** Makes every method of the member reject, as if the Guard did not answer. */
function failing<T extends object>(member: T): T {
  const wrapped: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(member)) {
    wrapped[name] =
      typeof value === 'function' ? () => Promise.reject(new GuardError('invalid-state', 'The Guard did not answer.')) : value;
  }
  return wrapped as T;
}

export function createSampleGuard(options: SampleGuardOptions = {}): SampleGuard {
  return createSampleGuardWithInternals(options).guard;
}

/** The sample Guard with its state, store and core, for the contract export. Nothing else reads them. */
export function createSampleGuardWithInternals(options: SampleGuardOptions = {}): {
  guard: SampleGuard;
  state: State;
  store: Store;
  core: Core;
} {
  const clock = options.now ?? (() => new Date());
  const { state } = seedState(clock(), options);
  const store = new Store(state, seedHistory(makeClock(clock())), clock);
  const core = createCore(state, store, options);
  installSubmit(core);

  // The core rules first, so their sample requests come before the areas' ones.
  const studio = createStudio(core);
  const { max, session, demo } = createMaxArea(core);
  registerFreeScripts(core);
  const coreProjects = createCoreProjects(core);
  const coreSettings = createSettings(core);
  const setup = createSetup(core);
  const { about, ...setupMethods } = setup;

  const guard: SampleGuard = {
    now: () => clock(),
    subscribe: (listener) => store.subscribe(listener),
    projects: { ...coreProjects, ...createProjects(core) },
    max,
    explorer: studio.explorer,
    tasks: studio.tasks,
    conversation: createConversation(core),
    changes: studio.changes,
    proposals: createProposals(core),
    decisions: createDecisions(core),
    session,
    recovery: createRecovery(core),
    scene: { ...createSceneTable(core), ...createSceneHealth(core), ...createSceneVersions(core) },
    history: studio.history,
    rules: studio.rules,
    lockedSet: createLockedSet(core),
    shots: { ...studio.shots, ...createShots(core) },
    pictures: { ...studio.pictures, ...createPictures(core) },
    film: createFilm(core),
    render: { ...studio.render, ...createRender(core) },
    library: { ...studio.library, ...createLibrarySources(core), ...createLibraryItems(core) },
    hub: { ...studio.hub, ...createHubDetails(core) },
    workflows: createWorkflows(core),
    setup: setupMethods,
    settings: { ...coreSettings, about },
    delivery: createDelivery(core),
    demo,
    tools: {
      submit: async (request) => {
        await core.wait(core.latencyMs);
        // The shape is checked first, then the AI side's request is read from a fresh copy that does not say who
        // asked or what the approval card says: the person is this Seat's, and the title is the Guard's own.
        let copy: ActionRequest;
        try {
          const problem = requestShapeProblem(request);
          if (problem) throw new GuardError('invalid-input', problem);
          copy = aiSideCopy(request);
        } catch (error) {
          if (error instanceof GuardError) throw error;
          throw new GuardError('invalid-input', 'The Guard could not read this request: it is not a request. Nothing was made.');
        }
        // Only a GuardError leaves the Guard. Anything else is not said to have done nothing: it may have.
        try {
          return clone(core.submit(copy));
        } catch (error) {
          if (error instanceof GuardError) throw error;
          throw new GuardError('invalid-state', 'The Guard could not finish this request. Look at Changes and History for what it made.');
        }
      },
      checkDecision: (changeId) =>
        core.reply(() => {
          const change = core.change(changeId);
          return { changeId: change.id, state: change.state };
        }),
    },
  };

  const record = guard as unknown as Record<string, object>;
  for (const name of options.failAreas ?? []) {
    if (name !== 'tools' && record[name]) record[name] = failing(record[name]);
  }
  core.setGuard(guard);
  return { guard, state, store, core };
}
