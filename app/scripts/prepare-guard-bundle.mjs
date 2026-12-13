// Builds release/guard-bundle/, the Guard and what it needs, for the Windows installer (electron-builder.yml ships it
// as resources/guard/). Runs on the Mac: it copies the Python sources, exports the locked requirements for Windows and
// downloads the Windows wheels for them. Nothing is signed or published. See docs/windows-packaging.md.
//   node scripts/prepare-guard-bundle.mjs [--skip-wheels]

import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repo = resolve(appRoot, '..');
const out = join(appRoot, 'release', 'guard-bundle');
const wheels = join(out, 'wheels');
const uv = process.env.STHYRA_UV || 'uv';
const uvx = process.env.STHYRA_UVX || 'uvx';
const skipWheels = process.argv.includes('--skip-wheels');
// [win] The uv.exe and the Python 3.13 runtime to ship are added on the workstation (docs/windows-packaging.md, step 2); this script only prepares the Guard and its wheels.

/** What the wheels are for: Windows on 64-bit Intel/AMD, CPython 3.13 (the Guard's `requires-python`). */
const TARGET = { platform: 'win_amd64', python: '3.13' };
const MARKER_ENV = {
  sys_platform: 'win32',
  platform_system: 'Windows',
  os_name: 'nt',
  platform_machine: 'AMD64',
  platform_python_implementation: 'CPython',
  implementation_name: 'cpython',
  python_version: '3.13',
  python_full_version: '3.13.0',
};

function run(file, args, cwd) {
  const result = spawnSync(file, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 64 * 1024 * 1024 });
  if (result.error) throw new Error(`${file} could not run: ${result.error.message}. Install uv or name it with STHYRA_UV.`);
  if (result.status !== 0) throw new Error(`${file} ${args.join(' ')} stopped with exit code ${result.status}.`);
  return result.stdout;
}

/** `x == 'a' and y != 'b' or z == 'c'` for the Windows target. Anything it does not know stops the script. */
function markerHolds(marker) {
  return marker.split(/\s+or\s+/).some((all) =>
    all.split(/\s+and\s+/).every((term) => {
      const m = /^\s*([a-z_]+)\s*(==|!=)\s*'([^']*)'\s*$/.exec(term);
      if (!m || !(m[1] in MARKER_ENV)) throw new Error(`The marker "${term.trim()}" is not one this script can read.`);
      return (MARKER_ENV[m[1]] === m[3]) === (m[2] === '==');
    }),
  );
}

/** The locked requirements for Windows: markers decided for the target here, since pip only reads them for this Mac. */
function windowsRequirements() {
  const text = run(uv, ['export', '--frozen', '--no-dev', '--no-emit-project', '--no-header'], join(repo, 'guard'));
  const entries = text.replace(/\\\r?\n/g, ' ').split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#'));
  const kept = [];
  for (const entry of entries) {
    const hashAt = entry.indexOf(' --hash=');
    const spec = (hashAt < 0 ? entry : entry.slice(0, hashAt)).trim();
    const hashes = hashAt < 0 ? '' : entry.slice(hashAt);
    const [requirement, marker] = spec.split(/\s;\s/);
    if (marker !== undefined && !markerHolds(marker)) continue;
    kept.push(`${requirement}${hashes}`);
  }
  return kept;
}

function copyTree(from, to) {
  cpSync(from, to, {
    recursive: true,
    filter: (source) => !['__pycache__', '.venv', '.pytest_cache', '.DS_Store', 'tests'].includes(basename(source)) && !source.endsWith('.pyc'),
  });
}

function main() {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });

  mkdirSync(join(out, 'guard'), { recursive: true });
  copyTree(join(repo, 'guard', 'src'), join(out, 'guard', 'src'));
  for (const file of ['pyproject.toml', 'uv.lock', 'README.md']) {
    if (existsSync(join(repo, 'guard', file))) cpSync(join(repo, 'guard', file), join(out, 'guard', file));
  }
  for (const folder of ['max', 'extensions', 'contract']) copyTree(join(repo, folder), join(out, folder));

  const requirements = windowsRequirements();
  const requirementsFile = join(out, 'requirements-win_amd64.txt');
  writeFileSync(requirementsFile, `${requirements.join('\n')}\n`);
  console.log(`requirements-win_amd64.txt: ${requirements.length} packages`);

  if (skipWheels) return;
  mkdirSync(wheels, { recursive: true });
  // --no-deps: the export already lists every package, pinned.
  run(
    uvx,
    ['pip', 'download', '--platform', TARGET.platform, '--python-version', TARGET.python, '--only-binary=:all:', '--no-deps', '-r', requirementsFile, '-d', wheels],
    appRoot,
  );
  const count = readdirSync(wheels).filter((name) => name.endsWith('.whl')).length;
  console.log(`wheels: ${count} Windows wheels in release/guard-bundle/wheels`);
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
