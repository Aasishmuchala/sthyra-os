// This runs in the default environment: src/test/setup.ts needs a window, so the node docblock cannot be used here.
// The Guard contract export (plan C1, C5): the list of every Guard method and the sample Guard's whole world, written to
// `contract/` for the Python Guard and the wire client. Without STHYRA_WRITE_CONTRACT=1 the files are only compared.

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { createSampleGuardWithInternals } from '../sample';
import type { State } from '../sample/store';
import type { HistoryEntry } from '../types';

const HERE = dirname(fileURLToPath(import.meta.url));
const CONTRACT = join(HERE, '../../../../contract');
const SAMPLE_DIR = join(HERE, '../sample');
const WORLD_TIME = '2026-12-09T10:00:00.000Z';
const MAX_BYTES = 8 * 1024 * 1024;
const WRITE = process.env.STHYRA_WRITE_CONTRACT === '1';

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

function build() {
  const made = createSampleGuardWithInternals({ latencyMs: 0, applyStepMs: 0, now: () => new Date('2026-12-09T10:00:00Z') });
  return { ...made, record: made.guard as unknown as Record<string, unknown> };
}

/** `member.method` for every function on every member of the Guard, sorted. */
function methodsOf(record: Record<string, unknown>): string[] {
  const names: string[] = [];
  for (const [member, value] of Object.entries(record)) {
    if (member === 'now' || member === 'subscribe') continue;
    if (value && typeof value === 'object') {
      for (const [name, fn] of Object.entries(value)) if (typeof fn === 'function') names.push(`${member}.${name}`);
    }
  }
  return names.sort();
}

const READS = /^(list|get|status|instances|openScenes|jobs|pool|search|samplePictures|sources|holding|maxPlugins|extensions|connectors|standards|suggestions|sampleRequests|record|briefing|spend|apps|clips|about|sampleFolders|templates|areas|versions|objects|dependencies|checks|reviews|intakes|folders|desk|drawings|files|health|sdk|extension|connector|itemDetail|reviews|cameras|job|outputs|vantage|storyboard|pathChecks|pack|intake)/;

/** The world must be the sample's own start: reading may create an area's data, nothing else. */
function withoutAreas(state: State): string {
  const { areas: _areas, ...rest } = state as State & { areas: unknown };
  return JSON.stringify(rest);
}

/** Calls one read method of every area, so each area's data exists in `state.areas`. */
async function touchEveryArea(record: Record<string, unknown>, state: State) {
  const ids = [state.extensions[0]?.id, state.connectors[0]?.id, state.library[0]?.id];
  for (const [member, value] of Object.entries(record)) {
    if (member === 'now' || member === 'subscribe' || member === 'tools' || member === 'demo') continue;
    if (!value || typeof value !== 'object') continue;
    for (const [name, fn] of Object.entries(value as Record<string, unknown>)) {
      if (typeof fn !== 'function' || !READS.test(name) || fn.length > 1) continue;
      for (const argument of ['veranza', undefined, ...ids]) {
        try {
          await (fn as (a?: string) => Promise<unknown>)(argument);
        } catch {
          // A read that does not fit the argument is tried again without it.
        }
      }
    }
  }
}

/** Every area name that sample/areas/*.ts creates with `.area(`. */
function areaNamesInSource(): string[] {
  const dir = join(SAMPLE_DIR, 'areas');
  const names = new Set<string>();
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.ts') || file.includes('.test.')) continue;
    for (const m of readFileSync(join(dir, file), 'utf8').matchAll(/\.area(?:<[^(]*>)?\(\s*'([A-Za-z]+)'/g)) names.add(m[1]);
  }
  return [...names].sort();
}

async function buildWorld() {
  const { guard, state, store, core, record } = build();
  const before = withoutAreas(state);
  const historyBefore = state.projects.reduce((n, p) => n + store.readHistory(p.id).length, 0);
  await touchEveryArea(record, state);
  if (withoutAreas(state) !== before || state.projects.reduce((n, p) => n + store.readHistory(p.id).length, 0) !== historyBefore) {
    throw new Error('A method treated as a read changed the sample world: take it out of READS.');
  }

  const registered = core.registered.map(({ group, request }) => ({
    group,
    id: request.id,
    projectId: request.projectId,
    label: request.label,
    role: request.role ?? 'coordinator',
  }));

  // What each known Free Script writes: the seeded one is the Guard's own table, so each is run on a fresh Guard.
  const freeScripts: { code: string; language: string; effects: { objectId: string; property: string; after: string }[] }[] = [];
  for (const script of Object.values(await import('../sample/core/freeScript')).filter((v): v is string => typeof v === 'string' && v.startsWith('--'))) {
    const fresh = build();
    const out = await fresh.guard.tools.submit({
      projectId: 'veranza',
      role: 'technical',
      requestKind: 'free-script',
      action: 'free-script.propose',
      values: { script, purpose: 'Contract export' },
    });
    if (out.status !== 'awaiting-decision') throw new Error('The Free Script was not put to the person.');
    await fresh.guard.decisions.approve(out.changeId);
    const written = fresh.state.scriptEffects[out.changeId] ?? [];
    freeScripts.push({ code: script, language: 'maxscript', effects: written.map((w) => ({ objectId: w.objectId, property: w.property, after: w.after })) });
  }

  const history: HistoryEntry[] = state.projects.flatMap((p) => store.readHistory(p.id));
  history.sort((a, b) => a.at.localeCompare(b.at) || a.seq - b.seq);

  return {
    world: { exportedAt: WORLD_TIME, state: JSON.parse(JSON.stringify(state)), history, freeScripts, registered },
    guard,
    state,
  };
}

function check(file: string, expected: Buffer | string) {
  const path = join(CONTRACT, file);
  const same = existsSync(path) && (typeof expected === 'string' ? readFileSync(path, 'utf8') === expected : readFileSync(path).equals(expected));
  if (WRITE) {
    if (!same) writeFileSync(path, expected);
    return;
  }
  if (!same) throw new Error(`contract/${file} is out of date: run npm run contract:export`);
}

describe('the Guard contract export', () => {
  it('lists every Guard method', () => {
    const methods = methodsOf(build().record);
    expect(methods.length).toBeGreaterThan(150);
    expect(methods).toContain('tools.submit');
    expect(methods).toContain('demo.setMaxConnection');
    check('guard-client.methods.json', json({ methods }));
  });

  it('writes the sample world, deterministic and complete', async () => {
    const { world, state } = await buildWorld();
    for (const name of areaNamesInSource()) expect(Object.keys(state.areas), `area ${name}`).toContain(name);
    expect(world.state.projects.length).toBe(4);
    expect(world.history.length).toBeGreaterThan(0);
    expect(world.freeScripts.length).toBe(3);
    expect(world.freeScripts.every((s) => s.effects.length > 0)).toBe(true);
    expect(world.registered.length).toBeGreaterThan(0);

    // Same inputs, same bytes.
    const again = (await buildWorld()).world;
    expect(json(again)).toBe(json(world));

    const text = json(world);
    if (Buffer.byteLength(text) > MAX_BYTES) {
      // mtime 0: gzip's header time is zero by default in node.
      check('sample-world.json.gz', gzipSync(text));
    } else {
      check('sample-world.json', text);
    }
    if (existsSync(join(CONTRACT, 'sample-world.json.gz'))) {
      expect(gunzipSync(readFileSync(join(CONTRACT, 'sample-world.json.gz'))).toString()).toBe(text);
    }
  });
});
