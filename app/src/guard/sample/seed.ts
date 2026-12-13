// The sample Guard's state at start-up, from the seed data.

import type { SampleGuardOptions } from '../client';
import type { State } from './store';
import { padId } from './rules';
import { makeClock, type Clock } from './data/clock';
import { seedSeats } from './data/seats';
import { seedFolderScans, seedMaxStatus, seedProjects, seedSampleFolders, seedSpendLines } from './data/projects';
import { seedLockedSets, seedScene } from './data/scene';
import { seedChanges, seedRecords } from './data/changes';
import { seedMessages, seedPlans, seedQuotes } from './data/conversation';
import { seedRules } from './data/rules';
import { seedExplorer } from './data/explorer';
import { seedTaskChange, seedTasks } from './data/tasks';
import { seedShots } from './data/shots';
import { seedPictures } from './data/pictures';
import { seedPool, seedRenderJobs } from './data/render';
import { seedHolding, seedLibrary, seedPictureMatches, seedSamplePictures } from './data/library';
import { seedConnectors, seedExtensions, seedMaxPlugins } from './data/hub';
import { seedKeys, seedRoles } from './data/settings';
import { seedMaxWindows } from './data/maxWindows';
import { seedRecoveryPoints } from './data/recovery';
import { seedStandards } from './data/standards';

export function seedState(now: Date, options: SampleGuardOptions): { state: State; c: Clock } {
  const c = makeClock(now);
  const projects = seedProjects(c);
  const changes = seedChanges(c);
  const recoveryPoints = seedRecoveryPoints(c);
  const state: State = {
    seats: seedSeats(c),
    projects,
    spendLines: seedSpendLines(),
    maxStatus: seedMaxStatus(projects),
    maxWindows: seedMaxWindows(c),
    maxRunning: true,
    scene: seedScene(),
    explorer: seedExplorer(c),
    tasks: seedTasks(c),
    taskChange: seedTaskChange(),
    messages: seedMessages(c),
    plans: seedPlans(),
    quotes: seedQuotes(c),
    changes,
    records: seedRecords(changes),
    sessions: projects.map((p, i) => {
      // Each attached Project's session started with the newest session-start Recovery Point of its scene.
      const point = [...recoveryPoints].reverse().find((rp) => rp.projectId === p.id && rp.reason === 'session-start');
      return {
        id: padId('session', 40 + i),
        projectId: p.id,
        startedAt: point?.takenAt ?? (p.id === 'veranza' ? c.min(45) : c.h(3)),
        recoveryPoint: point ? { fileName: point.fileName, takenAt: point.takenAt } : null,
        standingApprovals: [],
        state: 'active' as const,
        recoveryPointId: point?.id ?? null,
      };
    }),
    rules: seedRules(c),
    lockedSets: seedLockedSets(c),
    shots: seedShots(c),
    pictures: seedPictures(c),
    renderJobs: seedRenderJobs(c),
    pool: seedPool(),
    library: seedLibrary(c),
    holding: seedHolding(c),
    samplePictures: seedSamplePictures(),
    pictureMatches: seedPictureMatches(),
    maxPlugins: seedMaxPlugins(),
    extensions: seedExtensions(c),
    connectors: seedConnectors(),
    keys: seedKeys(c),
    roles: seedRoles(),
    defaultSetting: 'cloud-allowed',
    defaultCapCents: 10000,
    defaultsConfirmations: 0,
    theme: options.initialTheme ?? 'light',
    sampleFolders: seedSampleFolders(),
    folderScans: seedFolderScans(),
    recoveryPoints,
    standards: seedStandards(),
    proposals: [],
    scriptEffects: {},
    sequence: {},
    areas: {},
    // Generated ids start above every seeded number, so a new id never names a seeded record.
    counters: { change: 148, quote: 32, message: 1000, history: 1000, other: 1000, sequence: 0 },
  };
  return { state, c };
}
