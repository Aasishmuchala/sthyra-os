// Finds, starts, watches and stops the Python Guard for the shell. No Electron import: tests drive it against a fake
// Guard script. A Guard named by <data>/guard.json that answers /health in the same mode is used as it is and never
// stopped by the app; otherwise the app starts its own, restarts it with backoff, and stops it on quit once nothing is
// applying (plan decision: the Guard outlives the app only if the app did not start it, or while a Change is applying).

import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import type { GuardProcessState } from '../src/guard/bridge.js';

export type GuardMode = 'stand-in' | 'carrier';

export interface GuardEndpoint {
  baseUrl: string;
  port: number;
  /** The app secret (plan C2), read from the data folder. It never leaves the main process. */
  secret: string;
  /** False for a Guard found running: the app never stops a Guard it did not start. */
  startedByApp: boolean;
  pid: number | null;
}

export interface GuardHealth {
  ok: boolean;
  applying: boolean;
  mode?: string;
}

export type GuardStopOutcome = 'stopped' | 'left-running' | 'not-started-by-app' | 'none';

export interface GuardProcessOptions {
  mode: GuardMode;
  dataDir: string;
  /** The program and its first arguments; `serve --data-dir <d> --port 0 --mode <m>` is appended. */
  command: { file: string; args: string[] };
  env?: NodeJS.ProcessEnv;
  onState?(state: GuardProcessState): void;
  /** Called each time a Guard answers: the first start, a restart, or one found running. */
  onEndpoint?(endpoint: GuardEndpoint): void;
  log?(line: string): void;
  healthIntervalMs?: number;
  healthTimeoutMs?: number;
  /** Pings in a row a started Guard may miss before it is stopped and started again. */
  missedHealthLimit?: number;
  backoffMs?: readonly number[];
  readyTimeoutMs?: number;
  /** How long quitting waits for /health to say nothing is applying. */
  stopWaitMs?: number;
  killWaitMs?: number;
}

export interface GuardProcess {
  start(): void;
  /** Resolves with the Guard's address once one answers; rejects after `timeoutMs` with the last problem seen. */
  ready(timeoutMs?: number): Promise<GuardEndpoint>;
  stop(): Promise<GuardStopOutcome>;
  readonly state: GuardProcessState;
  readonly endpoint: GuardEndpoint | null;
  /** The last reason a start failed, in plain words, or null. */
  readonly problem: string | null;
}

const READY_LINE = /^GUARD READY port=(\d+) mode=([\w-]+)$/;
const BACKOFF_MS = [1000, 2000, 4000, 8000, 16000, 30000];

export function createGuardProcess(options: GuardProcessOptions): GuardProcess {
  const {
    mode,
    dataDir,
    command,
    env = process.env,
    onState,
    onEndpoint,
    log = () => undefined,
    healthIntervalMs = 5000,
    healthTimeoutMs = 3000,
    missedHealthLimit = 3,
    backoffMs = BACKOFF_MS,
    readyTimeoutMs = 120000,
    stopWaitMs = 60000,
    killWaitMs = 10000,
  } = options;

  let state: GuardProcessState = 'stopped';
  let endpoint: GuardEndpoint | null = null;
  let child: ChildProcess | null = null;
  let problem: string | null = null;
  /** A Guard in another mode answering for this data folder: a second Guard there cannot start. */
  let conflict: string | null = null;
  let started = false;
  let stopping = false;
  let attempt = 0;
  let missed = 0;
  let healthTimer: NodeJS.Timeout | undefined;
  let restartTimer: NodeJS.Timeout | undefined;
  const waiters = new Set<{ resolve(endpoint: GuardEndpoint): void; reject(error: Error): void }>();

  function setState(next: GuardProcessState) {
    if (state === next) return;
    state = next;
    onState?.(next);
  }

  function readSecret(): string | null {
    try {
      const secret = readFileSync(join(dataDir, 'secrets', 'app-secret'), 'utf8').trim();
      return secret || null;
    } catch {
      return null;
    }
  }

  function readHealth(port: number): Promise<GuardHealth | null> {
    return new Promise((resolve) => {
      const req = request({ host: '127.0.0.1', port, path: '/health', method: 'GET', timeout: healthTimeoutMs }, (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          body += chunk;
        });
        res.on('end', () => {
          try {
            const value = JSON.parse(body) as Partial<GuardHealth>;
            if (res.statusCode !== 200 || value.ok !== true) return resolve(null);
            resolve({ ok: true, applying: value.applying === true, mode: typeof value.mode === 'string' ? value.mode : undefined });
          } catch {
            resolve(null);
          }
        });
        res.on('error', () => resolve(null));
      });
      req.on('timeout', () => req.destroy());
      req.on('error', () => resolve(null));
      req.end();
    });
  }

  /** A Guard already running for this data folder, in this mode. */
  async function findRunning(): Promise<GuardEndpoint | null> {
    conflict = null;
    let info: { pid?: unknown; port?: unknown; mode?: unknown };
    try {
      info = JSON.parse(readFileSync(join(dataDir, 'guard.json'), 'utf8')) as typeof info;
    } catch {
      return null;
    }
    const port = info.port;
    if (typeof port !== 'number' || !Number.isInteger(port) || port <= 0 || port > 65535) return null;
    const health = await readHealth(port);
    if (!health) return null;
    if ((health.mode ?? info.mode) !== mode) {
      conflict = `The Guard running for this data folder is in ${String(health.mode ?? info.mode)} mode, not ${mode}.`;
      log(conflict);
      return null;
    }
    const secret = readSecret();
    if (!secret) return null;
    const pid = typeof info.pid === 'number' ? info.pid : null;
    return { baseUrl: `http://127.0.0.1:${port}`, port, secret, startedByApp: false, pid };
  }

  function becomeReady(next: GuardEndpoint) {
    endpoint = next;
    missed = 0;
    problem = null;
    setState('ready');
    onEndpoint?.(next);
    for (const waiter of [...waiters]) waiter.resolve(next);
    waiters.clear();
    scheduleHealth();
  }

  function failed(reason: string) {
    problem = reason;
    log(reason);
    endpoint = null;
    clearTimeout(healthTimer);
    if (stopping) return;
    setState('restarting');
    const delay = backoffMs[Math.min(attempt, backoffMs.length - 1)];
    attempt += 1;
    clearTimeout(restartTimer);
    restartTimer = setTimeout(() => void connect(), delay);
  }

  async function connect() {
    const running = await findRunning();
    if (stopping) return;
    if (running) becomeReady(running);
    else spawnGuard();
  }

  function spawnGuard() {
    try {
      mkdirSync(dataDir, { recursive: true });
    } catch {
      return failed('The Guard could not start: its data folder could not be made.');
    }
    const args = [...command.args, 'serve', '--data-dir', dataDir, '--port', '0', '--mode', mode];
    let proc: ChildProcess;
    try {
      // [win] T27: the packaged app runs the bundled Guard with the bundled uv and Python, and no process group exists.
      proc = spawn(command.file, args, { detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'inherit'], env, windowsHide: true });
    } catch (error) {
      return failed(`The Guard could not start: ${(error as Error).message}`);
    }
    child = proc;
    let settled = false;
    let readyAt: number | null = null;
    const readyTimer = setTimeout(() => {
      if (readyAt !== null || settled) return;
      log(`The Guard did not say it was ready within ${Math.round(readyTimeoutMs / 1000)} s.`);
      void terminate(proc);
    }, readyTimeoutMs);
    const end = (reason: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(readyTimer);
      if (child === proc) child = null;
      if (!stopping) failed(reason);
    };

    createInterface({ input: proc.stdout! }).on('line', (line) => {
      const ready = READY_LINE.exec(line.trim());
      if (!ready || readyAt !== null || settled) {
        log(`guard: ${line}`);
        return;
      }
      readyAt = Date.now();
      clearTimeout(readyTimer);
      const port = Number(ready[1]);
      const secret = readSecret();
      if (!secret) {
        log('The Guard started without an app secret in its data folder.');
        void terminate(proc);
        return;
      }
      if (child === proc && !stopping) becomeReady({ baseUrl: `http://127.0.0.1:${port}`, port, secret, startedByApp: true, pid: proc.pid ?? null });
    });
    proc.on('error', (error: NodeJS.ErrnoException) => {
      end(
        error.code === 'ENOENT'
          ? `The Guard could not start: ${command.file} was not found. Install uv or name it with STHYRA_UV.`
          : `The Guard could not start: ${error.message}`,
      );
    });
    proc.on('exit', (code, signal) => {
      if (readyAt !== null) return end(`The Guard stopped (${code ?? signal}).`);
      end(`${conflict ? `${conflict} ` : ''}The Guard stopped before it was ready (${code ?? signal}).`);
    });
  }

  function scheduleHealth() {
    clearTimeout(healthTimer);
    healthTimer = setTimeout(() => void checkHealth(), healthIntervalMs);
  }

  async function checkHealth() {
    const current = endpoint;
    if (stopping || !current) return;
    const health = await readHealth(current.port);
    if (stopping || endpoint !== current) return;
    if (health) {
      missed = 0;
      attempt = 0;
      if (state !== 'ready') setState('ready');
      scheduleHealth();
      return;
    }
    missed += 1;
    if (current.startedByApp) {
      const proc = child;
      if (proc && missed >= missedHealthLimit) {
        log(`The Guard did not answer ${missed} times in a row; it is started again.`);
        void terminate(proc);
        return;
      }
    } else if (!processAlive(current.pid)) {
      failed('The Guard that was running has stopped; the app starts its own.');
      return;
    } else if (missed >= missedHealthLimit) {
      setState('restarting');
    }
    scheduleHealth();
  }

  function signalTree(proc: ChildProcess, signal: NodeJS.Signals) {
    if (proc.pid === undefined) return;
    try {
      // [win] T27: stop the bundled Guard's whole process tree on Windows (taskkill /T), proved on the workstation.
      if (process.platform === 'win32') proc.kill(signal);
      else process.kill(-proc.pid, signal);
    } catch {
      // Already gone.
    }
  }

  function treeAlive(proc: ChildProcess): boolean {
    if (proc.pid === undefined) return false;
    if (process.platform === 'win32') return proc.exitCode === null && proc.signalCode === null;
    try {
      process.kill(-proc.pid, 0);
      return true;
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === 'EPERM';
    }
  }

  async function until(check: () => boolean, ms: number): Promise<boolean> {
    const deadline = Date.now() + ms;
    while (!check()) {
      if (Date.now() >= deadline) return false;
      await sleep(50);
    }
    return true;
  }

  /** SIGTERM to the Guard and everything it started (uv, then Python), SIGKILL if any of it outlives `killWaitMs`. */
  async function terminate(proc: ChildProcess) {
    if (!treeAlive(proc)) return;
    signalTree(proc, 'SIGTERM');
    if (await until(() => !treeAlive(proc), killWaitMs)) return;
    log('The Guard did not stop when asked; it is stopped by force.');
    signalTree(proc, 'SIGKILL');
    await until(() => !treeAlive(proc), 5000);
  }

  return {
    get state() {
      return state;
    },
    get endpoint() {
      return endpoint;
    },
    get problem() {
      return problem;
    },

    start() {
      if (started) return;
      started = true;
      setState('starting');
      void connect();
    },

    ready(timeoutMs = 90000) {
      if (endpoint && state !== 'stopped') return Promise.resolve(endpoint);
      if (stopping) return Promise.reject(new Error('The Guard is stopping.'));
      return new Promise<GuardEndpoint>((resolve, reject) => {
        const waiter = {
          resolve: (value: GuardEndpoint) => {
            clearTimeout(timer);
            resolve(value);
          },
          reject: (error: Error) => {
            clearTimeout(timer);
            reject(error);
          },
        };
        const timer = setTimeout(() => {
          waiters.delete(waiter);
          reject(new Error(problem ? `The Guard did not start. ${problem}` : 'The Guard did not start in time.'));
        }, timeoutMs);
        waiters.add(waiter);
      });
    },

    async stop() {
      if (stopping) return 'none';
      stopping = true;
      clearTimeout(healthTimer);
      clearTimeout(restartTimer);
      for (const waiter of [...waiters]) waiter.reject(new Error('The Guard is stopping.'));
      waiters.clear();
      const proc = child;
      const current = endpoint;
      if (!proc) {
        setState('stopped');
        return current && !current.startedByApp ? 'not-started-by-app' : 'none';
      }
      if (current) {
        const deadline = Date.now() + stopWaitMs;
        for (;;) {
          const health = await readHealth(current.port);
          if (!health || !health.applying) break;
          if (Date.now() >= deadline) {
            log('A Change is still applying: the Guard keeps running to finish it.');
            setState('stopped');
            return 'left-running';
          }
          await sleep(Math.min(1000, Math.max(0, deadline - Date.now())));
        }
      }
      await terminate(proc);
      endpoint = null;
      setState('stopped');
      return 'stopped';
    },
  };
}

function processAlive(pid: number | null): boolean {
  if (pid === null) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
