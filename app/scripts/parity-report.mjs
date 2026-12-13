// Reads a vitest JSON report from the parity run and the not-built list, and prints the C9 line.
// Usage: node scripts/parity-report.mjs <report.json> [--require-all]

import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const requireAll = args.includes('--require-all');
const reportPath = args.find((a) => !a.startsWith('--'));
if (!reportPath) {
  console.error('usage: node scripts/parity-report.mjs <report.json> [--require-all]');
  process.exit(2);
}

const normalise = (name) => name.replace(/\s*>\s*/g, ' ').replace(/\s+/g, ' ').trim();
const here = dirname(fileURLToPath(import.meta.url));
// A run with --outputFile keeps its list beside the report; older runs used the shared default.
const ownList = `${resolve(reportPath)}.notbuilt.jsonl`;
const listPath = existsSync(ownList) ? ownList : resolve(here, '../../.router/logs/parity-notbuilt.jsonl');
const notBuilt = new Set();
if (existsSync(listPath)) {
  for (const line of readFileSync(listPath, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      notBuilt.add(normalise(JSON.parse(line).name));
    } catch {
      // A broken line is ignored.
    }
  }
}

const report = JSON.parse(readFileSync(reportPath, 'utf8'));
let passed = 0;
let waiting = 0;
let other = 0;
let local = 0;
for (const file of report.testResults ?? []) {
  const results = file.assertionResults ?? [];
  if (results.length === 0 && file.status === 'failed') other += 1;
  for (const test of results) {
    if (test.status === 'passed') passed += 1;
    else if (test.status === 'failed') {
      const name = normalise(test.fullName ?? [...(test.ancestorTitles ?? []), test.title].join(' '));
      if (notBuilt.has(name)) waiting += 1;
      else {
        other += 1;
        console.error(`FAILED: ${name}`);
      }
    } else if (test.status === 'skipped' || test.status === 'pending') local += 1;
  }
}

console.log(`parity: ${passed} passed, ${waiting} waiting on unbuilt methods, ${other} other failures, ${local} local-only`);
process.exit(other > 0 || (requireAll && waiting > 0) ? 1 : 0);
