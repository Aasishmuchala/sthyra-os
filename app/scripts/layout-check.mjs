// Layout check: loads each hash route at each width and theme in headless Chrome and fails a capture when
// the page scrolls sideways or any visible text or control reaches past the right edge with no scrolling
// ancestor of its own.
//
// Usage: node scripts/layout-check.mjs --base <dev server address> --routes <comma list or @file, one hash route per line>
//          [--widths 1024,1440] [--themes light,dark] [--out <folder>] [--chrome-port <n>] [--profile <folder>]
//          [--settle-ms 15000]
//
// A route line is a hash route, optionally with a query before the hash for the sample switches, and optionally an
// expected state after a space: `/projects`, `?fail=scene#/projects/veranza/scene expect=error`,
// `?slow=1#/workflows expect=loading`. Blank lines and lines starting with `//` are skipped. Before it measures and
// captures, the check waits until the page has settled: the screen is in the expected state (ready by default), no
// skeleton is on screen unless loading is expected, no picture in the window is still loading, and no finite
// animation (a sheet sliding in) is still running. If that does not happen within the time limit the capture fails
// with "did not settle".
//
// It starts headless Chrome itself (own temporary profile, removed at the end) and talks to it over the DevTools
// port with Node's built-in WebSocket and fetch. No dependency. Prints one line per capture and a last line
// "layout-check: <n> captures, <m> failed"; exits 1 when m > 0.

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const THEME_KEY = 'sthyra-os.theme';

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i].startsWith('--')) out[argv[i].slice(2)] = argv[i + 1] !== undefined && !argv[i + 1].startsWith('--') ? argv[++i] : 'true';
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
if (!args.base || !args.routes) {
  console.error('Usage: node scripts/layout-check.mjs --base <address> --routes <comma list or @file> [--widths 1024,1440] [--themes light,dark] [--out <folder>] [--chrome-port <n>] [--profile <folder>]');
  process.exit(2);
}

const base = args.base.replace(/\/+$/, '') + '/';
const routeText = args.routes.startsWith('@') ? readFileSync(args.routes.slice(1), 'utf8').split('\n') : args.routes.split(',');
const EXPECTS = ['ready', 'loading', 'error'];
// Each line: [?query]#/route or /route, then an optional "expect=<ready|loading|error>".
const routes = routeText
  .map((r) => r.trim())
  .filter((r) => r && !r.startsWith('//'))
  .map((line) => {
    const [address, ...rest] = line.split(/\s+/);
    const expect = (rest.find((t) => t.startsWith('expect=')) ?? 'expect=ready').slice('expect='.length);
    if (!EXPECTS.includes(expect)) throw new Error(`Unknown expected state "${expect}" in "${line}"`);
    const hashAt = address.indexOf('#');
    const query = hashAt > 0 ? address.slice(0, hashAt) : '';
    const route = hashAt >= 0 ? address.slice(hashAt + 1) : address;
    return { line, query, route: route.startsWith('/') ? route : `/${route}`, expect };
  });
const settleMs = Number(args['settle-ms'] ?? 15000);
const widths = (args.widths ?? '1024,1440').split(',').map((w) => Number(w.trim()));
const themes = (args.themes ?? 'light,dark').split(',').map((t) => t.trim());
const port = Number(args['chrome-port'] ?? 9222);
const outDir = args.out && args.out !== 'true' ? args.out : null;
if (outDir) mkdirSync(outDir, { recursive: true });

const ownProfile = !args.profile;
const profile = args.profile ?? mkdtempSync(join(tmpdir(), 'layout-check-'));
mkdirSync(profile, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Runs in the page. Returns the reasons the layout fails, as strings.
function inspectPage() {
  const reasons = [];
  const vw = window.innerWidth;
  const root = document.documentElement;
  if (root.scrollWidth > vw) reasons.push(`page scrolls sideways (scrollWidth ${root.scrollWidth} > ${vw})`);

  const holdsContent = (el) => {
    if (/^(BUTTON|INPUT|SELECT|TEXTAREA|A|IMG|SVG)$/i.test(el.tagName)) return true;
    return Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim() !== '');
  };
  const scrolls = (el) => /(auto|scroll|hidden|clip)/.test(getComputedStyle(el).overflowX);
  const seen = [];
  for (const el of document.body.querySelectorAll('*')) {
    if (!holdsContent(el)) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0 || rect.right <= vw + 1) continue;
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none') continue;
    let contained = false;
    for (let p = el.parentElement; p && p !== document.body && p !== root; p = p.parentElement) {
      if (scrolls(p) && p.getBoundingClientRect().right <= vw + 1) {
        contained = true;
        break;
      }
    }
    if (contained) continue;
    const label = (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().replace(/\s+/g, ' ').slice(0, 40);
    seen.push(`${el.tagName.toLowerCase()} "${label}" ends at ${Math.round(rect.right)}`);
  }
  if (seen.length) reasons.push(`${seen.length} past the right edge: ${seen.slice(0, 3).join('; ')}`);
  return reasons;
}

// Runs in the page with the expected state. Returns 'settled' or what it is still waiting for.
function settleState(expect) {
  const screen = document.querySelector('[data-screen][data-state]');
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight;
  };
  const skeletons = Array.from(document.querySelectorAll('.skeleton, [aria-busy="true"]:not(button)')).filter(visible);
  if (expect === 'loading') {
    // The loading state is the picture: a skeleton must be on screen (the Project's own frame may still be loading).
    if (skeletons.length === 0) return 'no skeleton yet';
  } else {
    if (!screen) return 'no screen';
    if (screen.dataset.state === 'loading') return 'screen loading';
    if (skeletons.length > 0) return 'skeleton on screen';
    if (expect === 'error') {
      const shown = screen.dataset.state === 'error' || Array.from(document.querySelectorAll('.notice--danger')).some(visible);
      if (!shown) return 'no error shown';
    } else if (screen.dataset.state !== 'ready') {
      return `screen ${screen.dataset.state}`;
    }
  }
  // A picture still loading inside the window; lazy ones below the fold are not waited for.
  if (Array.from(document.images).some((img) => !img.complete && img.getBoundingClientRect().top < window.innerHeight)) return 'pictures';
  // A sheet sliding in or a fade still running. Endless ones (a skeleton's shimmer, a spinner) are not waited for.
  const running = document.getAnimations().filter((a) => {
    if (a.playState !== 'running') return false;
    const end = a.effect?.getComputedTiming?.().endTime;
    return typeof end === 'number' && Number.isFinite(end);
  });
  if (running.length > 0) return 'animating';
  return 'settled';
}

let chrome;
let failed = 0;
let total = 0;
try {
  chrome = spawn(
    CHROME,
    ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', 'about:blank'],
    { stdio: 'ignore' },
  );
  let version = null;
  for (let i = 0; i < 100 && !version; i += 1) {
    try {
      version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    } catch {
      await sleep(150);
    }
  }
  if (!version) throw new Error(`Chrome did not open its DevTools port ${port}`);

  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let nextId = 0;
  const pending = new Map();
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  };
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, (msg) => (msg.error ? reject(new Error(`${method}: ${msg.error.message}`)) : resolve(msg.result)));
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true })).result.value;

  await send('Page.enable');
  await send('Runtime.enable');

  for (const theme of themes) {
    // The theme is stored where ThemeProvider stores it, before any page script runs.
    const added = await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `try { localStorage.setItem(${JSON.stringify(THEME_KEY)}, ${JSON.stringify(theme)}); } catch {}`,
    });
    for (const width of widths) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
      for (const { line, query, route, expect } of routes) {
        total += 1;
        let reasons = [];
        let actualTheme = '?';
        try {
          await send('Page.navigate', { url: 'about:blank' });
          await send('Page.navigate', { url: `${base}${query}#${route}` });
          // Settled twice in a row, so a state that flickers between frames is not captured.
          let status = 'not checked';
          let settledRuns = 0;
          const started = Date.now();
          while (Date.now() - started < settleMs) {
            await sleep(120);
            status = await evaluate(`(${settleState.toString()})(${JSON.stringify(expect)})`);
            settledRuns = status === 'settled' ? settledRuns + 1 : 0;
            if (settledRuns >= 2) break;
          }
          if (settledRuns < 2) reasons.push(`did not settle (${status})`);
          actualTheme = await evaluate('document.documentElement.dataset.theme || "none"');
          if (actualTheme !== theme) reasons.push(`theme was ${actualTheme}, not ${theme}`);
          reasons = reasons.concat(await evaluate(`(${inspectPage.toString()})()`));
          if (outDir) {
            const shot = await send('Page.captureScreenshot', { format: 'png' });
            const slug = `${query}${route}`.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'root';
            const name = `${slug}-${width}-${theme}.png`;
            writeFileSync(join(outDir, name), Buffer.from(shot.data, 'base64'));
          }
        } catch (error) {
          reasons.push(`check failed: ${error.message}`);
        }
        if (reasons.length) failed += 1;
        console.log(`${reasons.length ? 'FAIL' : 'ok  '} ${line} ${width} theme=${actualTheme}${reasons.length ? ` · ${reasons.join(' · ')}` : ''}`);
      }
    }
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: added.identifier });
  }
  ws.close();
} catch (error) {
  console.error(`layout-check: ${error.message}`);
  failed += 1;
} finally {
  if (chrome && !chrome.killed) chrome.kill();
  await sleep(300);
  if (ownProfile && existsSync(profile)) rmSync(profile, { recursive: true, force: true });
}

console.log(`layout-check: ${total} captures, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
