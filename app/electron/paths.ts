// The shell's command-line flags and the places it reads from. Pure: no Electron import, so tests run it in Node.

import { existsSync } from 'node:fs';
import { delimiter, isAbsolute, join, resolve } from 'node:path';

export type GuardFlag = 'sample' | 'stand-in' | 'carrier';

export interface ShellOptions {
  /** `sample`: the window keeps the in-memory sample Guard and no Python starts. */
  guard: GuardFlag;
  /** The Guard's data folder (plan C6). */
  dataDir: string;
  /** The built renderer (Vite's output folder). */
  rendererDir: string;
  /** A Vite dev server on this Mac, loaded instead of the built renderer. */
  devUrl: string | null;
  /** Load hidden, print one SMOKE line, exit. */
  smoke: boolean;
}

export interface ShellContext {
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  home: string;
  cwd: string;
  /** The folder holding package.json, dist/ and dist-electron/. */
  appRoot: string;
}

export class ShellOptionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ShellOptionError';
  }
}

/** The scheme the built renderer is served from, so every response carries the CSP and reads stay inside it. */
export const APP_SCHEME = 'sthyra-app';
export const APP_HOST = 'bundle';
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;
/** Pictures the Guard made, proxied by the main process with the app secret. */
export const MEDIA_SCHEME = 'sthyra-media';

const GUARD_FLAGS: readonly GuardFlag[] = ['sample', 'stand-in', 'carrier'];
const VALUE_FLAGS = ['guard', 'data-dir', 'renderer-dir', 'dev-url'] as const;
type ValueFlag = (typeof VALUE_FLAGS)[number];

/** Reads `--guard=…`, `--data-dir …`, `--renderer-dir …`, `--dev-url …` and `--smoke`; every other argument is left to Chromium. */
export function parseShellOptions(argv: readonly string[], context: ShellContext): ShellOptions {
  const values: Partial<Record<ValueFlag, string>> = {};
  let smoke = false;
  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--smoke') {
      smoke = true;
      continue;
    }
    if (!arg.startsWith('--')) continue;
    const eq = arg.indexOf('=');
    const name = (eq >= 0 ? arg.slice(2, eq) : arg.slice(2)) as ValueFlag;
    if (!VALUE_FLAGS.includes(name)) continue;
    let value: string | undefined;
    if (eq >= 0) value = arg.slice(eq + 1);
    else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) value = argv[++i];
    if (!value) throw new ShellOptionError(`--${name} needs a value.`);
    values[name] = value;
  }

  const guard = (values.guard ?? defaultGuardFlag(context.platform)) as GuardFlag;
  if (!GUARD_FLAGS.includes(guard)) throw new ShellOptionError(`--guard must be one of ${GUARD_FLAGS.join(', ')}.`);

  return {
    guard,
    dataDir: values['data-dir'] ? resolve(context.cwd, values['data-dir']) : defaultDataDir(context.platform, context.env, context.home),
    rendererDir: values['renderer-dir'] ? resolve(context.cwd, values['renderer-dir']) : join(context.appRoot, 'dist'),
    devUrl: values['dev-url'] ? loopbackDevUrl(values['dev-url']) : null,
    smoke,
  };
}

export function defaultGuardFlag(platform: NodeJS.Platform): GuardFlag {
  return platform === 'win32' ? 'carrier' : 'stand-in';
}

/** Plan C6: the Guard's data folder. */
export function defaultDataDir(platform: NodeJS.Platform, env: NodeJS.ProcessEnv, home: string): string {
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', 'Sthyra OS');
  // [win] C6: confirm %LOCALAPPDATA%\Sthyra OS\ on the workstation, with the secrets/ ACL set by the Guard.
  if (platform === 'win32') return join(env.LOCALAPPDATA ?? join(home, 'AppData', 'Local'), 'Sthyra OS');
  return join(env.XDG_DATA_HOME ?? join(home, '.local', 'share'), 'Sthyra OS');
}

/** A dev server is accepted only on this machine: the window that loads it holds the Guard's preload API. */
function loopbackDevUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ShellOptionError('--dev-url must be an address such as http://127.0.0.1:4320.');
  }
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
    throw new ShellOptionError('--dev-url must be an http address on 127.0.0.1 or localhost.');
  }
  return url.origin + url.pathname;
}

/** The repository holding guard/, max/ and contract/, one level above app/. */
export function repoRoot(appRoot: string): string {
  return resolve(appRoot, '..');
}

/** Methods the Electron main process may call that the window may not (plan C7). */
export function appInternalMethodsFile(appRoot: string): string {
  return join(repoRoot(appRoot), 'contract', 'guard-app-internal.methods.json');
}

/**
 * uv, which runs the Guard on the Mac. An app opened from the Finder gets a short PATH, so the usual install places are
 * tried after PATH. `STHYRA_UV` names it outright.
 */
export function findUv(env: NodeJS.ProcessEnv, home: string, platform: NodeJS.Platform, exists: (file: string) => boolean = existsSync): string {
  const name = platform === 'win32' ? 'uv.exe' : 'uv';
  if (env.STHYRA_UV && isAbsolute(env.STHYRA_UV)) return env.STHYRA_UV;
  const dirs = [
    ...(env.PATH ?? '').split(platform === 'win32' ? ';' : delimiter).filter(Boolean),
    join(home, '.local', 'bin'),
    join(home, '.cargo', 'bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ];
  for (const dir of dirs) {
    const file = join(dir, name);
    if (exists(file)) return file;
  }
  return name;
}

/** `uv run --project <repo>/guard python -m sthyra_guard`; the Guard process manager appends `serve …`. */
export function guardCommand(appRoot: string, uv: string): { file: string; args: string[] } {
  return { file: uv, args: ['run', '--project', join(repoRoot(appRoot), 'guard'), 'python', '-m', 'sthyra_guard'] };
}

/** How the shell starts its Guard and where it reads the app-internal methods: from the repository, or packaged. */
export interface GuardLaunch {
  command: { file: string; args: string[] };
  env: NodeJS.ProcessEnv;
  appInternalMethodsFile: string;
}

export interface LaunchContext {
  /** `app.isPackaged`: the installed app, whose own files sit inside app.asar. */
  packaged: boolean;
  /** `process.resourcesPath`: the installer copies release/guard-bundle/ to <resources>/guard/ (electron-builder.yml). */
  resourcesPath: string;
  appRoot: string;
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  home: string;
  exists?: (file: string) => boolean;
}

/**
 * From the repository: `uv run --project <repo>/guard`. Packaged: the bundle's own uv and Python 3.13 run the bundle's
 * Guard sources with its requirements from the bundled wheels, never from the network (docs/windows-packaging.md,
 * steps 2 and 3). The bundle keeps the repository's layout (guard/src, max/, extensions/, contract/), so the Guard
 * finds its Extensions and contract beside it as it does in the repository.
 */
export function guardLaunch(context: LaunchContext): GuardLaunch {
  const { packaged, resourcesPath, appRoot, platform, env, home, exists = existsSync } = context;
  if (!packaged) {
    return { command: guardCommand(appRoot, findUv(env, home, platform, exists)), env, appInternalMethodsFile: appInternalMethodsFile(appRoot) };
  }
  const bundle = join(resourcesPath, 'guard');
  const windows = platform === 'win32';
  // [win] T27: the bundled uv.exe and Python 3.13 runtime under <resources>/guard/runtime/, placed on the workstation (packaging step 2).
  const uv = env.STHYRA_UV && isAbsolute(env.STHYRA_UV) ? env.STHYRA_UV : join(bundle, 'runtime', windows ? 'uv.exe' : 'uv');
  const python = join(bundle, 'runtime', 'python', windows ? 'python.exe' : join('bin', 'python3'));
  return {
    command: {
      file: uv,
      // [win] T27: an environment made offline from the wheelhouse (packaging step 3), proved by a first start on the workstation.
      args: [
        'run',
        '--offline',
        '--no-index',
        '--find-links',
        join(bundle, 'wheels'),
        '--no-project',
        '--with-requirements',
        join(bundle, 'requirements-win_amd64.txt'),
        '--python',
        python,
        'python',
        '-m',
        'sthyra_guard',
      ],
    },
    env: {
      ...env,
      PYTHONPATH: [join(bundle, 'guard', 'src'), join(bundle, 'max')].join(windows ? ';' : ':'),
      UV_PYTHON_DOWNLOADS: 'never',
    },
    appInternalMethodsFile: join(bundle, 'contract', 'guard-app-internal.methods.json'),
  };
}
