// Runs in the default environment: src/test/setup.ts needs a window, so the node docblock cannot be used. The code
// under test imports nothing from the window.

import { join } from 'node:path';
import { findUv, guardCommand, guardLaunch, parseShellOptions, ShellOptionError, type ShellContext } from './paths';

const MAC: ShellContext = { platform: 'darwin', env: {}, home: '/Users/seat', cwd: '/work/app', appRoot: '/repo/app' };

describe('shell flags', () => {
  it('defaults: stand-in on macOS, the Guard data folder of C6, the built renderer in dist', () => {
    expect(parseShellOptions(['electron', '.'], MAC)).toEqual({
      guard: 'stand-in',
      dataDir: '/Users/seat/Library/Application Support/Sthyra OS',
      rendererDir: '/repo/app/dist',
      devUrl: null,
      smoke: false,
    });
  });

  it('defaults to carrier on Windows', () => {
    expect(parseShellOptions(['Sthyra OS.exe'], { ...MAC, platform: 'win32', env: { LOCALAPPDATA: 'C:\\Local' } }).guard).toBe('carrier');
  });

  it('reads --flag=value and --flag value, and resolves relative folders against the working folder', () => {
    const options = parseShellOptions(
      ['electron', '.', '--smoke', '--guard=sample', '--renderer-dir', 'dist/t10', '--data-dir=../.router/logs/t10-data'],
      MAC,
    );
    expect(options).toEqual({
      guard: 'sample',
      dataDir: '/work/.router/logs/t10-data',
      rendererDir: '/work/app/dist/t10',
      devUrl: null,
      smoke: true,
    });
  });

  it('leaves flags it does not know to Chromium', () => {
    expect(parseShellOptions(['electron', '.', '--inspect=9229', '--guard', 'carrier'], MAC).guard).toBe('carrier');
  });

  it('refuses an unknown mode and a flag with no value', () => {
    expect(() => parseShellOptions(['electron', '--guard=max'], MAC)).toThrow(ShellOptionError);
    expect(() => parseShellOptions(['electron', '--data-dir'], MAC)).toThrow('--data-dir needs a value.');
  });

  it('accepts a dev server only on this machine', () => {
    expect(parseShellOptions(['electron', '--dev-url=http://127.0.0.1:4320'], MAC).devUrl).toBe('http://127.0.0.1:4320/');
    expect(parseShellOptions(['electron', '--dev-url', 'http://localhost:4320/'], MAC).devUrl).toBe('http://localhost:4320/');
    expect(() => parseShellOptions(['electron', '--dev-url=https://127.0.0.1:4320'], MAC)).toThrow(ShellOptionError);
    expect(() => parseShellOptions(['electron', '--dev-url=http://studio.example:4320'], MAC)).toThrow(ShellOptionError);
    expect(() => parseShellOptions(['electron', '--dev-url=not an address'], MAC)).toThrow(ShellOptionError);
  });
});

describe('the Guard command', () => {
  it('is uv run --project <repo>/guard python -m sthyra_guard', () => {
    expect(guardCommand('/repo/app', '/opt/homebrew/bin/uv')).toEqual({
      file: '/opt/homebrew/bin/uv',
      args: ['run', '--project', join('/repo', 'guard'), 'python', '-m', 'sthyra_guard'],
    });
  });

  it('finds uv on PATH, then in the usual install places, and takes STHYRA_UV first', () => {
    const present = new Set(['/usr/bin/x/uv', '/Users/seat/.local/bin/uv']);
    const exists = (file: string) => present.has(file);
    expect(findUv({ PATH: '/bin:/usr/bin/x' }, '/Users/seat', 'darwin', exists)).toBe('/usr/bin/x/uv');
    expect(findUv({ PATH: '/bin' }, '/Users/seat', 'darwin', exists)).toBe('/Users/seat/.local/bin/uv');
    expect(findUv({ PATH: '/bin', STHYRA_UV: '/tools/uv' }, '/Users/seat', 'darwin', exists)).toBe('/tools/uv');
    expect(findUv({ PATH: '' }, '/nowhere', 'darwin', () => false)).toBe('uv');
  });
});

describe('where the Guard is started from', () => {
  it('from the repository: uv run --project <repo>/guard, the environment as it is, the contract beside guard/', () => {
    const env = { PATH: '/opt/homebrew/bin' };
    expect(
      guardLaunch({ packaged: false, resourcesPath: '/unused', appRoot: '/repo/app', platform: 'darwin', env, home: MAC.home, exists: (f) => f === '/opt/homebrew/bin/uv' }),
    ).toEqual({
      command: { file: '/opt/homebrew/bin/uv', args: ['run', '--project', join('/repo', 'guard'), 'python', '-m', 'sthyra_guard'] },
      env,
      appInternalMethodsFile: join('/repo', 'contract', 'guard-app-internal.methods.json'),
    });
  });

  it("packaged: the bundle's uv and Python run its Guard offline from its wheels; the contract is the bundle's", () => {
    const resources = join('/Program Files', 'Sthyra OS', 'resources');
    const bundle = join(resources, 'guard');
    const launch = guardLaunch({
      packaged: true,
      resourcesPath: resources,
      appRoot: join(resources, 'app.asar'),
      platform: 'win32',
      env: { PATH: 'C:\\Windows', LOCALAPPDATA: 'C:\\Local' },
      home: 'D:\\seat',
      exists: () => true,
    });
    expect(launch.command).toEqual({
      file: join(bundle, 'runtime', 'uv.exe'),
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
        join(bundle, 'runtime', 'python', 'python.exe'),
        'python',
        '-m',
        'sthyra_guard',
      ],
    });
    expect(launch.env).toEqual({
      PATH: 'C:\\Windows',
      LOCALAPPDATA: 'C:\\Local',
      PYTHONPATH: `${join(bundle, 'guard', 'src')};${join(bundle, 'max')}`,
      UV_PYTHON_DOWNLOADS: 'never',
    });
    expect(launch.appInternalMethodsFile).toBe(join(bundle, 'contract', 'guard-app-internal.methods.json'));
    // Nothing is read from inside app.asar.
    expect(JSON.stringify(launch)).not.toContain('app.asar');
  });

  it('packaged: STHYRA_UV names the uv outright; on the Mac the bundle runs bin/python3', () => {
    const launch = guardLaunch({ packaged: true, resourcesPath: '/App/Resources', appRoot: '/App/Resources/app.asar', platform: 'darwin', env: { STHYRA_UV: '/tools/uv' }, home: MAC.home });
    expect(launch.command.file).toBe('/tools/uv');
    expect(launch.command.args).toContain(join('/App/Resources', 'guard', 'runtime', 'python', 'bin', 'python3'));
    expect(launch.env.PYTHONPATH).toBe(`${join('/App/Resources', 'guard', 'guard', 'src')}:${join('/App/Resources', 'guard', 'max')}`);
  });
});
