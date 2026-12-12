// Starts the Guard the vector files run against: a Node server over the sample Guard (`loopback`), or the Python
// Guard's test server (`python`, the default). Exports its address as STHYRA_PARITY_URL.

import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startSampleGuardServer, type SampleGuardServer } from './sampleGuardServer';

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_LIST = resolve(HERE, '../../.router/logs/parity-notbuilt.jsonl');

/** Each run keeps its own not-built list beside its JSON report (`<report>.notbuilt.jsonl`), so runs at the same
 * time do not empty each other's list. Without `--outputFile` the shared default is used. */
function notBuiltList(): string {
  if (process.env.STHYRA_PARITY_NOTBUILT) return resolve(process.env.STHYRA_PARITY_NOTBUILT);
  const argv = process.argv;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--outputFile=')) return `${resolve(arg.slice('--outputFile='.length))}.notbuilt.jsonl`;
    if (arg === '--outputFile' && argv[i + 1]) return `${resolve(argv[i + 1])}.notbuilt.jsonl`;
  }
  return DEFAULT_LIST;
}
const GUARD_DIR = resolve(HERE, '../../guard');

let loopback: SampleGuardServer | null = null;
let python: ChildProcess | null = null;

export async function setup() {
  const LIST = notBuiltList();
  process.env.STHYRA_PARITY_NOTBUILT = LIST;
  mkdirSync(dirname(LIST), { recursive: true });
  writeFileSync(LIST, '');
  const mode = process.env.STHYRA_GUARD_UNDER_TEST ?? 'python';
  if (mode === 'loopback') {
    loopback = await startSampleGuardServer(0);
    process.env.STHYRA_PARITY_URL = loopback.url;
    return;
  }
  const child = spawn('uv', ['run', '--frozen', '--project', GUARD_DIR, 'python', '-m', 'sthyra_guard', 'test-server', '--port', '0'], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  python = child;
  const port = await new Promise<number>((resolvePort, reject) => {
    let out = '';
    let err = '';
    const timer = setTimeout(() => reject(new Error(`The Python Guard test server did not start in 60 s.\n${err}`)), 60_000);
    child.stdout!.on('data', (chunk: Buffer) => {
      out += chunk.toString();
      const hit = out.match(/GUARD TEST READY port=(\d+)/);
      if (hit) {
        clearTimeout(timer);
        resolvePort(Number(hit[1]));
      }
    });
    child.stderr!.on('data', (chunk: Buffer) => {
      err += chunk.toString();
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`The Python Guard test server stopped (exit ${code}).\n${err}`));
    });
  });
  process.env.STHYRA_PARITY_URL = `http://127.0.0.1:${port}`;
}

export async function teardown() {
  if (loopback) await loopback.close();
  if (python && python.exitCode === null) python.kill('SIGTERM');
  loopback = null;
  python = null;
}
