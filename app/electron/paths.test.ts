// Runs in the default environment: src/test/setup.ts needs a window, so the node docblock cannot be used. The code
// under test imports nothing from the window.

import { join } from 'node:path';
import { findUv, guardCommand, parseShellOptions, ShellOptionError, type ShellContext } from './paths';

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
