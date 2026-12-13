// Runs in the default environment: src/test/setup.ts needs a window, so the node docblock cannot be used. The code
// under test uses node: modules only; the Guard is a fake script run by Node, written to a temp folder.

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import type { GuardProcessState } from '../src/guard/bridge';
import { createGuardProcess, type GuardProcess, type GuardProcessOptions } from './guardProcess';

// The fake Guard: `serve --data-dir <d> --port 0 --mode <m>`. It writes the app secret and guard.json, starts a child
// of its own (as uv starts Python), answers /health, and follows marker files in its data folder:
// `applying` (health says a Change is applying), `exit-once` (stops 50 ms after READY), `silent-once` (never says
// READY), `ignore-term` (ignores SIGTERM).
const FAKE_GUARD = String.raw`
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), { spawn } = require('node:child_process');
const argv = process.argv.slice(2), get = (name) => argv[argv.indexOf(name) + 1];
const dataDir = get('--data-dir'), mode = get('--mode');
const marker = (name) => path.join(dataDir, name);
const takeMarker = (name) => { if (!fs.existsSync(marker(name))) return false; fs.unlinkSync(marker(name)); return true; };
fs.appendFileSync(marker('starts.log'), process.pid + '\n');
fs.mkdirSync(marker('secrets'), { recursive: true });
fs.writeFileSync(path.join(dataDir, 'secrets', 'app-secret'), 'fake-app-secret\n');
const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
fs.appendFileSync(marker('grandchildren.log'), grandchild.pid + '\n');
if (fs.existsSync(marker('ignore-term'))) process.on('SIGTERM', () => {});
else process.on('SIGTERM', () => { try { fs.unlinkSync(marker('guard.json')); } catch {} grandchild.kill(); process.exit(0); });
const silent = takeMarker('silent-once'), exitOnce = takeMarker('exit-once');
const server = http.createServer((req, res) => {
  if (req.url !== '/health') { res.statusCode = 404; return res.end(); }
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ ok: true, applying: fs.existsSync(marker('applying')), mode }));
});
server.listen(0, '127.0.0.1', () => {
  const port = server.address().port;
  fs.writeFileSync(marker('guard.json'), JSON.stringify({ pid: process.pid, port, mode, startedAt: new Date().toISOString() }));
  if (!silent) process.stdout.write('GUARD READY port=' + port + ' mode=' + mode + '\n');
  if (exitOnce) setTimeout(() => process.exit(3), 50);
});
`;

let work: string;
let dataDir: string;
let script: string;
const managers: GuardProcess[] = [];
const outsidePids: number[] = [];

function pids(file: string): number[] {
  const full = join(dataDir, file);
  return existsSync(full) ? readFileSync(full, 'utf8').split('\n').filter(Boolean).map(Number) : [];
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

async function eventually(check: () => boolean, ms = 4000) {
  const deadline = Date.now() + ms;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('timed out waiting');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

function manager(overrides: Partial<GuardProcessOptions> = {}) {
  const states: GuardProcessState[] = [];
  const lines: string[] = [];
  const guard = createGuardProcess({
    mode: 'stand-in',
    dataDir,
    command: { file: process.execPath, args: [script] },
    onState: (state) => states.push(state),
    log: (line) => lines.push(line),
    healthIntervalMs: 50,
    healthTimeoutMs: 200,
    backoffMs: [50, 100],
    readyTimeoutMs: 3000,
    stopWaitMs: 3000,
    killWaitMs: 1000,
    ...overrides,
  });
  managers.push(guard);
  return { guard, states, lines };
}

/** A Guard started outside the app (as by another window or by hand), in its own process group. */
async function startOutside(mode: string): Promise<{ pid: number; port: number }> {
  mkdirSync(dataDir, { recursive: true });
  const proc = spawn(process.execPath, [script, 'serve', '--data-dir', dataDir, '--port', '0', '--mode', mode], { detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
  outsidePids.push(proc.pid!);
  const port = await new Promise<number>((resolve, reject) => {
    createInterface({ input: proc.stdout! }).on('line', (line) => {
      const match = /port=(\d+)/.exec(line);
      if (match) resolve(Number(match[1]));
    });
    proc.on('exit', () => reject(new Error('the outside Guard stopped')));
  });
  proc.stdout!.destroy();
  return { pid: proc.pid!, port };
}

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), 'sthyra-guardproc-'));
  dataDir = join(work, 'data');
  script = join(work, 'fake-guard.cjs');
  writeFileSync(script, FAKE_GUARD);
});

afterEach(async () => {
  for (const guard of managers.splice(0)) await guard.stop();
  for (const pid of [...pids('starts.log'), ...outsidePids.splice(0)]) {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      // Gone already.
    }
  }
  for (const pid of pids('grandchildren.log')) {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // Gone already.
    }
  }
  rmSync(work, { recursive: true, force: true });
});

describe('the Guard process', () => {
  it('starts a Guard, reads its READY line and the app secret, and stops it and everything it started', async () => {
    const { guard, states } = manager();
    guard.start();
    const endpoint = await guard.ready(4000);
    expect(endpoint).toMatchObject({ secret: 'fake-app-secret', startedByApp: true });
    expect(endpoint.baseUrl).toBe(`http://127.0.0.1:${endpoint.port}`);
    expect(states).toEqual(['starting', 'ready']);
    const [pid] = pids('starts.log');
    const [grandchild] = pids('grandchildren.log');
    expect(alive(pid) && alive(grandchild)).toBe(true);

    expect(await guard.stop()).toBe('stopped');
    expect(alive(pid)).toBe(false);
    await eventually(() => !alive(grandchild));
    expect(states.at(-1)).toBe('stopped');
  });

  it('uses a Guard already running for the data folder in the same mode, and never stops it', async () => {
    const outside = await startOutside('stand-in');
    const { guard } = manager();
    guard.start();
    const endpoint = await guard.ready(4000);
    expect(endpoint).toMatchObject({ port: outside.port, startedByApp: false, pid: outside.pid, secret: 'fake-app-secret' });
    expect(pids('starts.log')).toEqual([outside.pid]);
    expect(await guard.stop()).toBe('not-started-by-app');
    expect(alive(outside.pid)).toBe(true);
  });

  it('starts its own when the running Guard is in another mode, or guard.json names a Guard that is gone', async () => {
    const outside = await startOutside('carrier');
    const first = manager();
    first.guard.start();
    const endpoint = await first.guard.ready(4000);
    expect(endpoint.startedByApp).toBe(true);
    expect(endpoint.port).not.toBe(outside.port);
    expect(first.lines.join('\n')).toContain('in carrier mode, not stand-in');
    await first.guard.stop();

    writeFileSync(join(dataDir, 'guard.json'), JSON.stringify({ pid: 999999, port: 9, mode: 'stand-in' }));
    const second = manager();
    second.guard.start();
    expect((await second.guard.ready(4000)).startedByApp).toBe(true);
    expect(pids('starts.log')).toHaveLength(3);
  });

  it('starts the Guard again after it stops', async () => {
    const { guard, states } = manager();
    guard.start();
    await guard.ready(4000);
    // The next Guard stops 50 ms after READY; the one after it stays.
    writeFileSync(join(dataDir, 'exit-once'), '');
    process.kill(pids('starts.log')[0], 'SIGKILL');
    await eventually(() => pids('starts.log').length === 3 && guard.state === 'ready', 6000);
    expect(states.slice(0, 4)).toEqual(['starting', 'ready', 'restarting', 'ready']);
    expect(states.filter((state) => state === 'restarting')).toHaveLength(2);
  });

  it('waits longer before each new start, up to the last step of the backoff', async () => {
    const stamps: number[] = [];
    const { guard } = manager({
      command: { file: process.execPath, args: ['-e', 'process.exit(1)', '--'] },
      backoffMs: [100, 400],
      log: (line) => {
        if (line.startsWith('The Guard stopped before it was ready')) stamps.push(Date.now());
      },
    });
    guard.start();
    await eventually(() => stamps.length >= 4, 6000);
    const gaps = stamps.slice(1).map((stamp, i) => stamp - stamps[i]);
    expect(gaps[0]).toBeGreaterThanOrEqual(100);
    expect(gaps[1]).toBeGreaterThanOrEqual(400);
    expect(gaps[2]).toBeGreaterThanOrEqual(400);
    expect(guard.state).toBe('restarting');
  });

  it('stops and starts again a Guard that stops answering /health', async () => {
    const { guard, states, lines } = manager();
    guard.start();
    await guard.ready(4000);
    const [first] = pids('starts.log');
    process.kill(first, 'SIGSTOP');
    await eventually(() => pids('starts.log').length === 2 && states.at(-1) === 'ready', 6000);
    expect(alive(first)).toBe(false);
    expect(lines.join('\n')).toContain('did not answer 3 times in a row');
    expect((await guard.ready(100)).pid).toBe(pids('starts.log')[1]);
  });

  it('on quit waits while a Change is applying, then stops the Guard', async () => {
    const { guard } = manager();
    guard.start();
    await guard.ready(4000);
    writeFileSync(join(dataDir, 'applying'), '');
    const began = Date.now();
    const stopping = guard.stop();
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(alive(pids('starts.log')[0])).toBe(true);
    unlinkSync(join(dataDir, 'applying'));
    expect(await stopping).toBe('stopped');
    expect(Date.now() - began).toBeGreaterThanOrEqual(400);
    expect(alive(pids('starts.log')[0])).toBe(false);
  });

  it('leaves the Guard running when a Change is still applying after the wait', async () => {
    const { guard, lines } = manager({ stopWaitMs: 300 });
    guard.start();
    await guard.ready(4000);
    writeFileSync(join(dataDir, 'applying'), '');
    expect(await guard.stop()).toBe('left-running');
    expect(alive(pids('starts.log')[0])).toBe(true);
    expect(lines.join('\n')).toContain('A Change is still applying');
  });

  it('stops by force a Guard that ignores SIGTERM', async () => {
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(join(dataDir, 'ignore-term'), '');
    const { guard, lines } = manager({ killWaitMs: 300 });
    guard.start();
    await guard.ready(4000);
    expect(await guard.stop()).toBe('stopped');
    expect(alive(pids('starts.log')[0])).toBe(false);
    expect(lines.join('\n')).toContain('stopped by force');
  });

  it('starts again a Guard that never says READY', async () => {
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(join(dataDir, 'silent-once'), '');
    const { guard, lines } = manager({ readyTimeoutMs: 300 });
    guard.start();
    await guard.ready(4000);
    expect(pids('starts.log')).toHaveLength(2);
    expect(alive(pids('starts.log')[0])).toBe(false);
    expect(lines.join('\n')).toContain('did not say it was ready');
  });

  it('says plainly when the program to run is missing', async () => {
    const { guard, states } = manager({ command: { file: join(work, 'no-such-uv'), args: [] } });
    guard.start();
    await expect(guard.ready(300)).rejects.toThrow(/was not found\. Install uv or name it with STHYRA_UV/);
    expect(states).toContain('restarting');
    expect(guard.problem).toMatch(/was not found/);
  });
});
