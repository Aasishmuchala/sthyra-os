// House rules as tests (C12). Reads every .ts, .tsx and .css file under app/src except tests.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(HERE, '..');
const APP = resolve(HERE, '../..');

interface SourceFile {
  path: string; // relative to src, with forward slashes
  lines: string[];
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const FILES: SourceFile[] = walk(SRC)
  .filter((file) => /\.(ts|tsx|css)$/.test(file) && !/\.test\.[^.]+$/.test(file))
  .map((file) => ({
    path: relative(SRC, file).split(sep).join('/'),
    lines: readFileSync(file, 'utf8').split('\n'),
  }));

function findings(files: SourceFile[], check: (line: string) => string | null): string[] {
  const out: string[] = [];
  for (const file of files) {
    file.lines.forEach((line, i) => {
      const hit = check(line);
      if (hit) out.push(`${file.path}:${i + 1}: ${hit}: ${line.trim()}`);
    });
  }
  return out;
}

/** Rule 3's patterns, also written to contract/banned-words.json for the Guard's own check. */
const BANNED: [RegExp, string][] = [
    [/(?<!max )\bplugins?\b/i, '"plugin" without "Max"'],
    [/\bagents?\b/i, 'agent'],
    [/\bbots?\b/i, 'bot'],
    [/\borchestrator\b/i, 'orchestrator'],
    [/\bfarm\b/i, 'farm'],
    [/\bmarketplace\b/i, 'marketplace'],
    [/\bquarantine\b/i, 'quarantine'],
    [/\bauto-approve\b/i, 'auto-approve'],
    [/\btrust mode\b/i, 'trust mode'],
    [/\badd-on\b/i, 'add-on'],
    [/\bAI render\b/i, 'AI render'],
    [/\bAI image\b/i, 'AI image'],
    [/(?<![A-Za-z0-9_-])users?(?![A-Za-z0-9_-])/i, 'user'],
    [/(?<![A-Za-z0-9_-])snapshots?(?![A-Za-z0-9_-])/i, 'snapshot'],
    [/(?<![A-Za-z0-9_-])backups?(?![A-Za-z0-9_-])/i, 'backup'],
    [/(?<![A-Za-z0-9_-])pipelines?(?![A-Za-z0-9_-])/i, 'pipeline'],
    [/(?<![A-Za-z0-9_-])macros?(?![A-Za-z0-9_-])/i, 'macro'],
    [/(?<![A-Za-z0-9_-])provenance(?![A-Za-z0-9_-])/i, 'provenance'],
    [/(?<![A-Za-z0-9_-])metadata(?![A-Za-z0-9_-])/i, 'metadata'],
    [/(?<![A-Za-z0-9_-])scraped(?![A-Za-z0-9_-])/i, 'scraped'],
    [/(?<![A-Za-z0-9_-])subscriptions?(?![A-Za-z0-9_-])/i, 'subscription'],
    [/(?<![A-Za-z0-9_-])integrations?(?![A-Za-z0-9_-])/i, 'integration'],
    [/\p{Extended_Pictographic}/u, 'an emoji or pictograph'],
    [/\b(sk|rk|pk)-[A-Za-z0-9_-]{12,}/, 'something shaped like a secret'],
  ];

const under = (...prefixes: string[]) => (f: SourceFile) => prefixes.some((p) => f.path.startsWith(p) || f.path === p);

describe('conventions', () => {
  it('reads the source tree', () => {
    expect(FILES.length).toBeGreaterThan(40);
    expect(FILES.some((f) => f.path === 'styles/tokens.css')).toBe(true);
  });

  it('1. nothing reaches the network', () => {
    const patterns: [RegExp, string][] = [
      [/https?:\/\//, 'a web address'],
      [/\bfetch\(/, 'fetch('],
      [/XMLHttpRequest/, 'XMLHttpRequest'],
      [/WebSocket\(/, 'WebSocket('],
      [/EventSource\(/, 'EventSource('],
      [/sendBeacon/, 'sendBeacon'],
      [/@import\s+url\(/, '@import url('],
    ];
    const hits = findings(FILES, (line) => patterns.find(([re]) => re.test(line))?.[1] ?? null);
    expect(hits).toEqual([]);
  });

  it('2. colours live only in styles/tokens.css', () => {
    const css = FILES.filter((f) => f.path.endsWith('.css') && f.path !== 'styles/tokens.css');
    const hits = findings(css, (line) => {
      const code = line.replace(/\/\*.*?\*\//g, '');
      if (/#[0-9a-fA-F]{3,8}\b/.test(code) && !/^\s*#[\w-]+\s*[,{]/.test(code)) return 'a hex colour';
      if (/\brgba?\(/.test(code)) return 'rgb(';
      if (/\bhsla?\(/.test(code)) return 'hsl(';
      if (/gradient\(/.test(code)) return 'a gradient';
      const shadow = code.match(/box-shadow\s*:\s*([^;]+)/);
      if (shadow && !/^(none|var\(--[\w-]+\))\s*(!important)?\s*$/.test(shadow[1].trim())) return 'a box-shadow that is not none or a token';
      return null;
    });
    expect(hits).toEqual([]);
  });

  it('3. no banned words, no emoji, nothing shaped like a secret', () => {
    const scoped = FILES.filter(under('screens/', 'shell/', 'components/', 'guard/sample/', 'guard/labels.ts'));
    const hits = findings(scoped, (line) => BANNED.find(([re]) => re.test(line))?.[1] ?? null);
    expect(scoped.length).toBeGreaterThan(20);
    expect(hits).toEqual([]);
  });

  it("3b. contract/banned-words.json holds exactly rule 3's patterns, its code point ranges exactly the pictographs", () => {
    interface Pattern {
      source: string;
      flags: string;
      label: string;
      codePointRanges?: [number, number][];
    }
    const contract = JSON.parse(readFileSync(resolve(APP, '..', 'contract', 'banned-words.json'), 'utf8')) as { patterns: Pattern[] };
    expect(contract.patterns.map(({ source, flags, label }) => ({ source, flags, label }))).toEqual(
      BANNED.map(([re, label]) => ({ source: re.source, flags: re.flags, label })),
    );
    const pictographs = contract.patterns.find((p) => p.codePointRanges)!;
    const listed = new Set<number>();
    for (const [first, last] of pictographs.codePointRanges!) for (let cp = first; cp <= last; cp += 1) listed.add(cp);
    const re = new RegExp(pictographs.source, pictographs.flags);
    const differ: number[] = [];
    for (let cp = 0; cp <= 0x10ffff; cp += 1) {
      if (cp >= 0xd800 && cp <= 0xdfff) continue;
      if (re.test(String.fromCodePoint(cp)) !== listed.has(cp)) differ.push(cp);
    }
    expect(differ).toEqual([]);
  });

  it('4. screens and the shell never import the sample Guard', () => {
    const scoped = FILES.filter(under('screens/', 'shell/'));
    const hits = findings(scoped, (line) =>
      /(?:from|import)\s*\(?\s*['"][^'"]*guard\/sample[^'"]*['"]/.test(line) ? 'an import of guard/sample' : null,
    );
    expect(hits).toEqual([]);
  });

  it('6. every font-size is a --text-* token or inherit (one type scale)', () => {
    const css = FILES.filter((f) => f.path.endsWith('.css') && f.path !== 'styles/tokens.css');
    const hits = findings(css, (line) => {
      const code = line.replace(/\/\*.*?\*\//g, '');
      const size = code.match(/font-size\s*:\s*([^;]+)/);
      if (!size) return null;
      return /^(var\(--text-[a-z-]+\)|inherit)\s*(!important)?\s*$/.test(size[1].trim()) ? null : 'a font-size off the type scale';
    });
    expect(hits).toEqual([]);
  });

  it('5. package.json has exactly the pinned dependencies', () => {
    const pkg = JSON.parse(readFileSync(join(APP, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    expect(Object.keys(pkg.dependencies).sort()).toEqual(
      ['@anthropic-ai/claude-agent-sdk', '@fontsource-variable/inter', '@fontsource-variable/manrope', 'lucide-react', 'react', 'react-dom', 'react-router'].sort(),
    );
    expect(Object.keys(pkg.devDependencies).sort()).toEqual(
      [
        '@testing-library/jest-dom',
        '@testing-library/react',
        '@testing-library/user-event',
        '@types/node',
        '@types/react',
        '@types/react-dom',
        '@vitejs/plugin-react',
        'jsdom',
        'electron',
        'electron-builder',
        'typescript',
        'vite',
        'vitest',
      ].sort(),
    );
  });
});
