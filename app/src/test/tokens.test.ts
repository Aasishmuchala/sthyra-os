// WCAG contrast of the text tokens on every surface, in both themes (C12).

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../styles/tokens.css'), 'utf8');

function block(selector: RegExp): Record<string, string> {
  const match = css.match(selector);
  if (!match) throw new Error(`no block for ${selector}`);
  const values: Record<string, string> = {};
  for (const [, name, value] of match[1].matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) values[name] = value.trim();
  return values;
}

const light = block(/:root\s*\{([^}]*)\}/);
const dark = { ...light, ...block(/\[data-theme='dark'\]\s*\{([^}]*)\}/) };

function luminance(hex: string): number {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255);
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: string, b: string): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

/** A token's colour, following one var(--…) reference. */
function tokenColour(theme: Record<string, string>, name: string): string {
  const value = theme[name] ?? '';
  const ref = value.match(/^var\(--([\w-]+)\)$/);
  return ref ? theme[ref[1]] : value;
}

const TEXT = ['ink', 'ink-2', 'ink-3', 'ok', 'warning', 'danger'];
const SURFACES = ['paper', 'surface', 'surface-sunken'];

describe('tokens', () => {
  for (const [name, theme] of [
    ['light', light],
    ['dark', dark],
  ] as const) {
    for (const text of TEXT) {
      for (const surface of SURFACES) {
        it(`${name}: --${text} on --${surface} is at least 4.5:1`, () => {
          expect(theme[text]).toMatch(/^#[0-9a-fA-F]{6}$/);
          expect(contrast(theme[text], theme[surface])).toBeGreaterThanOrEqual(4.5);
        });
      }
    }
    it(`${name}: --on-ink on --ink is at least 4.5:1`, () => {
      expect(contrast(theme['on-ink'], theme.ink)).toBeGreaterThanOrEqual(4.5);
    });
    it(`${name}: --decision-line is a token colour that still reads as a line (3:1 on --surface-sunken)`, () => {
      const line = tokenColour(theme, 'decision-line');
      expect(line).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(contrast(line, theme['surface-sunken'])).toBeGreaterThanOrEqual(3);
    });
  }

  it('--decision-line is full ink in light and quieter than ink in dark', () => {
    expect(tokenColour(light, 'decision-line')).toBe(light.ink);
    expect(tokenColour(dark, 'decision-line')).not.toBe(dark.ink);
    expect(contrast(tokenColour(dark, 'decision-line'), dark['surface-sunken'])).toBeLessThan(
      contrast(dark.ink, dark['surface-sunken']),
    );
  });
});
