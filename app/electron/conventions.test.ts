// Rule 3 of src/test/conventions.test.ts (banned words, emoji, anything shaped like a secret) over every source file
// under app/electron, tests left out as there. The patterns are copied from rule 3. Module names in imports are not
// read (another party names them). A line may opt out of one word with a comment `conventions: allow <word> <reason>`
// (as the Guard's `# conventions: allow`), for a name another program fixes, such as an SDK option.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const FILES = walk(HERE)
  .filter((file) => /\.(ts|cts|mts|tsx)$/.test(file) && !/\.test\.[^.]+$/.test(file))
  .map((file) => ({ path: relative(HERE, file).split(sep).join('/'), lines: readFileSync(file, 'utf8').split('\n') }));

/** [pattern, label, the word an opt-out names]. */
const BANNED: [RegExp, string, string][] = [
  [/(?<!max )\bplugins?\b/i, '"plugin" without "Max"', 'plugin'],
  [/\bagents?\b/i, 'agent', 'agent'],
  [/\bbots?\b/i, 'bot', 'bot'],
  [/\borchestrator\b/i, 'orchestrator', 'orchestrator'],
  [/\bfarm\b/i, 'farm', 'farm'],
  [/\bmarketplace\b/i, 'marketplace', 'marketplace'],
  [/\bquarantine\b/i, 'quarantine', 'quarantine'],
  [/\bauto-approve\b/i, 'auto-approve', 'auto-approve'],
  [/\btrust mode\b/i, 'trust mode', 'trust-mode'],
  [/\badd-on\b/i, 'add-on', 'add-on'],
  [/\bAI render\b/i, 'AI render', 'ai-render'],
  [/\bAI image\b/i, 'AI image', 'ai-image'],
  [/(?<![A-Za-z0-9_-])users?(?![A-Za-z0-9_-])/i, 'user', 'user'],
  [/(?<![A-Za-z0-9_-])snapshots?(?![A-Za-z0-9_-])/i, 'snapshot', 'snapshot'],
  [/(?<![A-Za-z0-9_-])backups?(?![A-Za-z0-9_-])/i, 'backup', 'backup'],
  [/(?<![A-Za-z0-9_-])pipelines?(?![A-Za-z0-9_-])/i, 'pipeline', 'pipeline'],
  [/(?<![A-Za-z0-9_-])macros?(?![A-Za-z0-9_-])/i, 'macro', 'macro'],
  [/(?<![A-Za-z0-9_-])provenance(?![A-Za-z0-9_-])/i, 'provenance', 'provenance'],
  [/(?<![A-Za-z0-9_-])metadata(?![A-Za-z0-9_-])/i, 'metadata', 'metadata'],
  [/(?<![A-Za-z0-9_-])scraped(?![A-Za-z0-9_-])/i, 'scraped', 'scraped'],
  [/(?<![A-Za-z0-9_-])subscriptions?(?![A-Za-z0-9_-])/i, 'subscription', 'subscription'],
  [/(?<![A-Za-z0-9_-])integrations?(?![A-Za-z0-9_-])/i, 'integration', 'integration'],
  [/\p{Extended_Pictographic}/u, 'an emoji or pictograph', 'emoji'],
  [/\b(sk|rk|pk)-[A-Za-z0-9_-]{12,}/, 'something shaped like a secret', 'secret'],
];

/** Words a line opts out of: `conventions: allow <word> <reason>`; a missing reason opts out of nothing. */
function allowed(line: string): Set<string> {
  const words = new Set<string>();
  for (const match of line.matchAll(/conventions: allow ([a-z-]+)\s+\S/g)) words.add(match[1]);
  return words;
}

/** The line without the module names it imports from. */
function withoutModuleNames(line: string): string {
  return line.replace(/(\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|^\s*import\s+)(['"])[^'"]*\2/g, "$1''");
}

function findings(files: { path: string; lines: string[] }[]): string[] {
  const out: string[] = [];
  for (const file of files) {
    file.lines.forEach((line, i) => {
      const allow = allowed(line);
      const code = withoutModuleNames(line);
      const hit = BANNED.find(([re, , word]) => re.test(code) && !allow.has(word));
      if (hit) out.push(`${file.path}:${i + 1}: ${hit[1]}: ${line.trim()}`);
    });
  }
  return out;
}

describe('conventions in app/electron', () => {
  it('reads the shell sources', () => {
    expect(FILES.some((f) => f.path === 'main.ts')).toBe(true);
    expect(FILES.some((f) => f.path === 'preload.cts')).toBe(true);
  });

  it('3. no banned words, no emoji, nothing shaped like a secret', () => {
    expect(findings(FILES)).toEqual([]);
  });

  it('an opt-out names one word and gives a reason', () => {
    const sample = (line: string) => findings([{ path: 'x.ts', lines: [line] }]);
    expect(sample("const kind = 'user';")).toHaveLength(1);
    expect(sample("const kind = 'user'; // conventions: allow user the SDK's message type")).toEqual([]);
    expect(sample("const kind = 'user'; // conventions: allow user")).toHaveLength(1);
    expect(sample("const kind = 'user'; // conventions: allow agent the SDK's option")).toHaveLength(1);
  });

  it('module names in imports are not read; the names imported are', () => {
    const sample = (line: string) => findings([{ path: 'x.ts', lines: [line] }]);
    expect(sample("import { query } from '@anthropic-ai/claude-agent-sdk';")).toEqual([]);
    expect(sample("const sdk = await import('@anthropic-ai/claude-agent-sdk');")).toEqual([]);
    expect(sample("import { agents } from './x.js';")).toHaveLength(1);
  });
});
