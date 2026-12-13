// The conversation loop end to end, on a scripted model (T28, T30): the real loop (T11) with the SDK's real `query` and its
// Claude Code program, the real Guard in stand-in mode with its MCP routes and Anthropic proxy, and a fake Messages API
// on 127.0.0.1 behind the proxy (guard/tests/e2e/fake_anthropic.py, scripted by scripts.py there).
//
// It runs only from `scripts/run-loop-e2e.sh`, which puts the whole run in a sandbox that refuses every connection off
// this machine, and sets STHYRA_LOOP_E2E=1 and STHYRA_LOOP_E2E_DIR (a fresh temp folder). Anywhere else it is skipped.
// It checks for itself that the sandbox is in force before it starts anything.
//
// Hand-overs: the program runs a hand-over in the background unless the model says `run_in_background: false` or
// background tasks are turned off. The loop turns them off (T30), so the scripted Coordinator leaves the flag out, as a
// model may (STHYRA_LOOP_E2E_HAND_OVER=program-default, the default). `foreground` runs T28's script (`false` on every
// hand-over); `background` says `true` on every hand-over, as a model may ask. The checks are the same for all three.
//
// The Coordinator also tries three hand-overs the loop must refuse before anything starts (T30): to the program's own
// general-purpose helper, to a fork of itself, and to the Material Role with `isolation: "remote"`.
//
// The studio key is a made-up value stored through `settings.storeKey` into the Guard's memory key store. The SDK's
// program gets the turn's proxy token as its key, its own files under the Guard's temp data folder (CLAUDE_CONFIG_DIR)
// and a home folder of its own there, never the person's own (the run's stand-in for the person's home stays empty).
//
// One thing is added between the program and the Guard: a relay on 127.0.0.1 that passes every byte both ways and
// writes down what it saw (method, path, header names, the SHA-256 of each token, never a token), so the run can say
// which requests the program sent and which Role token each MCP call carried. The loop's adapter points the turn's
// two addresses (`proxyBaseUrl`, `mcpUrl`) at it; everything else of the turn is as the Guard answered it.
//
// Rule 3's words: the SDK's names for its delegation tool and its message types are quoted where they are read.

import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer, request, type IncomingHttpHeaders, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Change, HistoryEntry, Project } from '../../src/guard/types.js';
import { createConversationLoop } from './loop.js';
import { DELEGATION_TOOL, NOT_A_ROLE, NOT_HERE, roleTools, serverName } from './options.js';
import type {
  CanUseTool,
  ChatMessage,
  Conversation,
  ConversationGuard,
  LoopRoleId,
  OpenTurn,
  PermissionResult,
  QueryFn,
  QueryOptions,
  SDKMessage,
  SessionBriefing,
  Settings,
} from './types.js';

const ENABLED = process.env.STHYRA_LOOP_E2E === '1';
const WORK = process.env.STHYRA_LOOP_E2E_DIR ?? '';
const HAND_OVERS = ['program-default', 'foreground', 'background'] as const;
const HAND_OVER = HAND_OVERS.find((mode) => mode === process.env.STHYRA_LOOP_E2E_HAND_OVER) ?? 'program-default';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../../..');
const GUARD_DIR = join(REPO, 'guard');
const PYTHON = join(GUARD_DIR, '.venv', 'bin', 'python');
const FAKE = join(GUARD_DIR, 'tests', 'e2e', 'fake_anthropic.py');

// What scripts.py scripts, and what each answered call costs at its model's price in the Guard's table.
const PROJECT = 'veranza';
const WALL = ['obj-vz-2041', 'obj-vz-2042', 'obj-vz-2043'];
const MATERIAL = 'Bark_Dark';
const CENTS_PER_CALL = 3;
const TOOL_IDS = {
  look: 'toolu_e2e_01_coordinator_look',
  coordinatorAssign: 'toolu_e2e_02_coordinator_assign',
  toMaterial: 'toolu_e2e_03_hand_to_material',
  toTechnical: 'toolu_e2e_04_hand_to_technical',
  toBuiltin: 'toolu_e2e_05_hand_to_general_purpose',
  toFork: 'toolu_e2e_06_hand_to_fork',
  toMaterialRemote: 'toolu_e2e_07_hand_to_material_remote',
  materialAssign: 'toolu_e2e_11_material_assign',
  technicalLook: 'toolu_e2e_21_technical_look',
  builtinAssign: 'toolu_e2e_31_builtin_assign',
};
const MATERIAL_DONE = `${MATERIAL} on the three wall panels waits for your approval in Sthyra OS.`;
// Tools the program adds to every call on its own, beside the ones the options give: a placeholder with
// `defer_loading: true`, "Reserved placeholder that keeps deferred tool loading active; never call this tool." It has
// no `type`, so the Guard's proxy passes it on.
const PROGRAM_PLACEHOLDERS = ['DeferredToolPlaceholder'];
// The program's own hand-over types, offered beside the Roles (the system init message lists them).
const BUILTIN_TYPES = ['general-purpose', 'Explore', 'Plan'];
// The hand-overs the loop must refuse, and the reason each is refused with.
const REFUSED_HAND_OVERS: [string, string][] = [
  [TOOL_IDS.toBuiltin, NOT_A_ROLE],
  [TOOL_IDS.toFork, NOT_A_ROLE],
  [TOOL_IDS.toMaterialRemote, NOT_HERE],
];

// Made up for this run, shaped like nothing real.
const STUDIO_KEY = `e2e-made-up-studio-key-${process.pid}-${Date.now()}`;
const PROMPT = `Put ${MATERIAL} on the selected wall panels.`;
const RUN_TIMEOUT_MS = 240_000;

const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

// ---------------------------------------------------------------- processes this run starts

interface Started {
  child: ChildProcess;
  ready: RegExpMatchArray;
  output: string[];
}

const started: ChildProcess[] = [];

function startProcess(name: string, command: string, args: string[], env: NodeJS.ProcessEnv, ready: RegExp, timeoutMs = 60_000): Promise<Started> {
  return new Promise((done, fail) => {
    const child = spawn(command, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    started.push(child);
    const output: string[] = [];
    const logFile = join(WORK, `${name}.out`);
    let finished = false;
    const timer = setTimeout(() => {
      if (finished) return;
      finished = true;
      fail(new Error(`${name} did not start within ${timeoutMs} ms:\n${output.join('')}`));
    }, timeoutMs);
    const take = (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      output.push(text);
      writeFileSync(logFile, text, { flag: 'a' });
      const found = output.join('').match(ready);
      if (found && !finished) {
        finished = true;
        clearTimeout(timer);
        done({ child, ready: found, output });
      }
    };
    child.stdout?.on('data', take);
    child.stderr?.on('data', take);
    child.on('exit', (code, signal) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      fail(new Error(`${name} ended before it was ready (${code ?? signal}):\n${output.join('')}`));
    });
  });
}

/** Stops one process this run started, by its pid: SIGTERM, then SIGKILL after ten seconds. */
async function stopProcess(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const ended = new Promise<void>((done) => child.once('exit', () => done()));
  child.kill('SIGTERM');
  const timer = setTimeout(() => child.kill('SIGKILL'), 10_000);
  await ended;
  clearTimeout(timer);
}

function runOnce(command: string, args: string[]): Promise<{ code: number | null; output: string }> {
  return new Promise((done) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString('utf8')));
    child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString('utf8')));
    child.on('exit', (code) => done({ code, output }));
  });
}

// ---------------------------------------------------------------- the Guard's RPC (C2), as the Electron main process calls it

class RpcRefused extends Error {
  constructor(
    readonly method: string,
    readonly code: string,
    message: string,
  ) {
    super(`${method}: ${code}: ${message}`);
  }
}

function rpcCall<T>(port: number, secret: string, method: string, args: unknown[]): Promise<T> {
  const body = JSON.stringify({ args });
  return new Promise((done, fail) => {
    const sent = request(
      {
        host: '127.0.0.1',
        port,
        method: 'POST',
        path: `/rpc/${method}`,
        headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), authorization: `Bearer ${secret}` },
      },
      (answer) => {
        const chunks: Buffer[] = [];
        answer.on('data', (chunk: Buffer) => chunks.push(chunk));
        answer.on('end', () => {
          try {
            const reply = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
              ok: boolean;
              value?: T;
              error?: { code: string; message: string };
            };
            if (reply.ok) done(reply.value as T);
            else fail(new RpcRefused(method, reply.error?.code ?? 'unknown', reply.error?.message ?? ''));
          } catch (error) {
            fail(error);
          }
        });
      },
    );
    sent.on('error', fail);
    sent.end(body);
  });
}

// ---------------------------------------------------------------- the relay between the program and the Guard

interface RelayEntry {
  seq: number;
  method: string;
  path: string;
  query: string;
  host: string | null;
  headerNames: string[];
  userAgent: string | null;
  anthropicBeta: string | null;
  anthropicVersion: string | null;
  xApp: string | null;
  keySha256: string | null;
  bearerSha256: string | null;
  mcpMethod: string | null;
  mcpTool: string | null;
  mcpAction: string | null;
  /** For a Messages API call: the ids of the tool results it carries. */
  carried: string[] | null;
  status: number | null;
}

interface Relay {
  port: number;
  seen: RelayEntry[];
  close(): Promise<void>;
}

const HOP_BY_HOP = new Set(['connection', 'keep-alive', 'transfer-encoding', 'proxy-connection', 'upgrade', 'te', 'trailer']);

function header(headers: IncomingHttpHeaders, name: string): string | null {
  const value = headers[name];
  return Array.isArray(value) ? value.join(', ') : (value ?? null);
}

function mcpCall(path: string, body: Buffer): Pick<RelayEntry, 'mcpMethod' | 'mcpTool' | 'mcpAction'> {
  const none = { mcpMethod: null, mcpTool: null, mcpAction: null };
  if (!path.startsWith('/mcp')) return none;
  try {
    const sent = JSON.parse(body.toString('utf8')) as { method?: unknown; params?: { name?: unknown; arguments?: { action?: unknown } } };
    return {
      mcpMethod: typeof sent.method === 'string' ? sent.method : null,
      mcpTool: typeof sent.params?.name === 'string' ? sent.params.name : null,
      mcpAction: typeof sent.params?.arguments?.action === 'string' ? sent.params.arguments.action : null,
    };
  } catch {
    return none;
  }
}

/** The ids of the tool results a Messages API call carries. */
function carriedResults(path: string, body: Buffer): string[] | null {
  if (!path.startsWith('/anthropic/')) return null;
  try {
    const sent = JSON.parse(body.toString('utf8')) as { messages?: { content?: unknown }[] };
    return (sent.messages ?? []).flatMap((message) =>
      Array.isArray(message.content)
        ? message.content
            .filter((part): part is { type: string; tool_use_id: string } => part?.type === 'tool_result' && typeof part.tool_use_id === 'string')
            .map((part) => part.tool_use_id)
        : [],
    );
  } catch {
    return null;
  }
}

function startRelay(guardPort: number): Promise<Relay> {
  const seen: RelayEntry[] = [];
  const server: Server = createServer((incoming: IncomingMessage, outgoing) => {
    const chunks: Buffer[] = [];
    incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
    incoming.on('end', () => {
      const body = Buffer.concat(chunks);
      const url = new URL(incoming.url ?? '/', 'http://127.0.0.1');
      const bearer = header(incoming.headers, 'authorization')?.replace(/^Bearer\s+/i, '') ?? null;
      const key = header(incoming.headers, 'x-api-key');
      const entry: RelayEntry = {
        seq: seen.length + 1,
        method: incoming.method ?? '',
        path: url.pathname,
        query: url.search,
        host: header(incoming.headers, 'host'),
        headerNames: Object.keys(incoming.headers).sort(),
        userAgent: header(incoming.headers, 'user-agent'), // conventions: allow agent the HTTP header's name
        anthropicBeta: header(incoming.headers, 'anthropic-beta'),
        anthropicVersion: header(incoming.headers, 'anthropic-version'),
        xApp: header(incoming.headers, 'x-app'),
        keySha256: key ? sha256(key) : null,
        bearerSha256: bearer ? sha256(bearer) : null,
        ...mcpCall(url.pathname, body),
        carried: carriedResults(url.pathname, body),
        status: null,
      };
      seen.push(entry);
      const headers: Record<string, string | string[]> = {};
      for (const [name, value] of Object.entries(incoming.headers)) {
        if (value === undefined || HOP_BY_HOP.has(name)) continue;
        headers[name] = value;
      }
      headers.host = `127.0.0.1:${guardPort}`;
      if (headers.origin) headers.origin = `http://127.0.0.1:${guardPort}`;
      headers['content-length'] = String(body.length);
      const onward = request({ host: '127.0.0.1', port: guardPort, method: incoming.method, path: incoming.url, headers }, (answer) => {
        entry.status = answer.statusCode ?? null;
        const back: Record<string, string | string[]> = {};
        for (const [name, value] of Object.entries(answer.headers)) {
          if (value === undefined || HOP_BY_HOP.has(name)) continue;
          back[name] = value;
        }
        outgoing.writeHead(answer.statusCode ?? 502, back);
        answer.pipe(outgoing);
      });
      onward.on('error', () => {
        entry.status = 502;
        if (!outgoing.headersSent) outgoing.writeHead(502);
        outgoing.end();
      });
      onward.end(body);
    });
  });
  return new Promise((done) => {
    server.listen(0, '127.0.0.1', () => {
      done({
        port: (server.address() as AddressInfo).port,
        seen,
        close: () =>
          new Promise<void>((closed) => {
            server.closeAllConnections();
            server.close(() => closed());
          }),
      });
    });
  });
}

// ---------------------------------------------------------------- what the fake Messages API logged (fake_anthropic.py)

interface FakeEntry {
  seq: number;
  at: number;
  method: string;
  path: string;
  query: string;
  host: string | null;
  headerNames: string[];
  anthropicBeta: string | null;
  anthropicVersion: string | null;
  keySha256: string | null;
  hasAuthorization: boolean;
  route: 'messages' | 'count_tokens' | 'refused';
  status: number;
  who?: 'coordinator' | 'material' | 'technical' | 'builtin' | 'fork' | 'other';
  step?: string;
  model?: string;
  stream?: boolean;
  messageCount?: number;
  systemHead?: string;
  lastTexts?: string[];
  bodyKeys?: string[];
  toolNames?: string[];
  typedTools?: unknown[];
  otherTools?: string[];
  toolResults?: { id: string; isError: boolean; text: string }[];
  carried?: string[];
  answer?: { tool?: string; id?: string; text?: string; input?: Record<string, unknown> };
  delegationTool?: { description: string; properties: string[]; required: string[]; runInBackground: unknown; subagentType: unknown };
}

function readJsonLines<T>(file: string): T[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line) as T);
}

function resultText(entries: FakeEntry[], toolUseId: string): { text: string; isError: boolean; seq: number } | null {
  for (const entry of entries) {
    const found = entry.toolResults?.find((r) => r.id === toolUseId);
    if (found) return { text: found.text, isError: found.isError, seq: entry.seq };
  }
  return null;
}

// ---------------------------------------------------------------- the run

interface Asked {
  name: string;
  agentID: string | null;
  toolUseID: string;
  behavior: PermissionResult['behavior'] | null;
  action: string | null;
}

interface Run {
  guardPort: number;
  dataDir: string;
  open: OpenTurn;
  closed: { costCents: number }[];
  options: QueryOptions;
  asked: Asked[];
  messages: SDKMessage[];
  stderr: string[];
  fake: FakeEntry[];
  relay: RelayEntry[];
  guardLog: string[];
  chat: ChatMessage[];
  /** The Changes this run made (none of the sample world's). */
  newChanges: Change[];
  history: HistoryEntry[];
  spendBefore: number;
  spendAfter: number;
  historyBefore: number;
  debugOutbound: string[];
  /** What was written under the run's stand-in for the person's home, under the program's own home, and its config folder. */
  homeFiles: string[];
  ownHomeFiles: string[];
  configFiles: string[];
  sendError: string | null;
}

let run: Run | null = null;
let relay: Relay | null = null;

function need(): Run {
  if (!run) throw new Error('The run did not finish its set-up.');
  return run;
}

/** Every path under a folder, relative to it, to the given depth: what the program wrote there. */
function filesUnder(dir: string, depth = 3, prefix = ''): string[] {
  if (depth === 0 || !existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    return entry.isDirectory() ? [`${path}/`, ...filesUnder(join(dir, entry.name), depth - 1, path)] : [path];
  });
}

/** The Guard's log lines (method name, duration and outcome code only). */
function guardLogLines(dataDir: string): string[] {
  const dir = join(dataDir, 'logs');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.log'))
    .flatMap((name) => readFileSync(join(dir, name), 'utf8').split('\n'))
    .filter((line) => line.trim());
}

/** Lines of the program's debug log that name a connection it tried, with the host. Loopback ones are left out. */
function outboundAttempts(file: string): string[] {
  if (!existsSync(file)) return [];
  const lines = readFileSync(file, 'utf8').split('\n');
  const found = new Set<string>();
  for (const line of lines) {
    if (!/(EPERM|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|getaddrinfo|Unable to connect|ConnectionRefused|FailedToOpenSocket|connect )/i.test(line)) continue;
    const hosts = line.match(/\b(?:[a-z0-9-]+\.)+(?:com|net|io|ai|org|dev)\b|\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/gi) ?? [];
    for (const host of hosts) if (!/^127\./.test(host)) found.add(host);
  }
  return [...found].sort();
}

async function* recorded(stream: AsyncIterable<SDKMessage>, into: SDKMessage[]): AsyncIterable<SDKMessage> {
  for await (const message of stream) {
    into.push(message);
    yield message;
  }
}

async function setUp(): Promise<void> {
  if (!WORK || !existsSync(WORK)) throw new Error('STHYRA_LOOP_E2E_DIR must name a fresh temp folder (scripts/run-loop-e2e.sh makes one).');
  if (!existsSync(PYTHON)) throw new Error(`The Guard's environment is missing (${PYTHON}). Run \`uv sync --frozen\` in guard/ first.`);

  // The sandbox must be in force: a connection off this machine and a name lookup are refused.
  const canary = await runOnce(PYTHON, [FAKE, '--canary']);
  if (canary.code !== 0) throw new Error(`Not inside the run's sandbox, so nothing is started: ${canary.output.trim()}`);

  const dataDir = join(WORK, 'guard-data');
  const home = join(WORK, 'home');
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(home, { recursive: true });
  const baseEnv: NodeJS.ProcessEnv = { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: home, LANG: 'C.UTF-8' };

  const fake = await startProcess(
    'fake-anthropic',
    PYTHON,
    [FAKE, '--log', join(WORK, 'fake-anthropic.jsonl'), '--hand-over', HAND_OVER],
    baseEnv,
    /FAKE ANTHROPIC READY port=(\d+)/,
  );
  const fakePort = Number(fake.ready[1]);
  const guard = await startProcess(
    'guard',
    PYTHON,
    ['-m', 'sthyra_guard', 'serve', '--mode', 'stand-in', '--data-dir', dataDir, '--port', '0', '--test-anthropic-upstream', `http://127.0.0.1:${fakePort}`],
    { ...baseEnv, STHYRA_ALLOW_TEST_UPSTREAM: '1' },
    /GUARD READY port=(\d+) mode=stand-in/,
    120_000,
  );
  const guardPort = Number(guard.ready[1]);
  const secret = readFileSync(join(dataDir, 'secrets', 'app-secret'), 'utf8').trim();
  const rpc = <T>(method: string, ...args: unknown[]) => rpcCall<T>(guardPort, secret, method, args);
  relay = await startRelay(guardPort);
  const relayOrigin = `http://127.0.0.1:${relay.port}`;

  await rpc('settings.storeKey', 'key-anthropic', STUDIO_KEY);
  const spendBefore = (await rpc<Project>('projects.get', PROJECT)).spendCents;
  const historyBefore = (await rpc<HistoryEntry[]>('history.list', PROJECT)).length;
  const chatBefore = (await rpc<Conversation>('conversation.get', PROJECT)).messages.length;
  const changesBefore = new Set((await rpc<Change[]>('changes.list', PROJECT)).map((c) => c.id));

  const opened: OpenTurn[] = [];
  const closed: { costCents: number }[] = [];
  const guardClient: ConversationGuard = {
    ai: {
      openTurn: async (projectId) => {
        const open = await rpc<OpenTurn>('ai.openTurn', projectId);
        opened.push(open);
        const through = (address: string) => address.replace(/^http:\/\/127\.0\.0\.1:\d+/, relayOrigin);
        return { ...open, proxyBaseUrl: through(open.proxyBaseUrl), mcpUrl: through(open.mcpUrl) };
      },
      closeTurn: async (turnId) => {
        const answer = await rpc<{ costCents: number }>('ai.closeTurn', turnId);
        closed.push(answer);
        return answer;
      },
    },
    conversation: {
      get: (projectId) => rpc<Conversation>('conversation.get', projectId),
      appendMessage: (projectId, author, blocks) => rpc<ChatMessage>('conversation.appendMessage', projectId, author, blocks),
      sdkSession: (projectId) => rpc<string | null>('conversation.sdkSession', projectId),
      setSdkSession: async (projectId, sdkSessionId) => {
        await rpc('conversation.setSdkSession', projectId, sdkSessionId);
      },
    },
    rules: { briefing: (projectId) => rpc<SessionBriefing>('rules.briefing', projectId) },
    settings: { get: () => rpc<Settings>('settings.get') },
  };

  const sdk = await import('@anthropic-ai/claude-agent-sdk');
  const asked: Asked[] = [];
  const messages: SDKMessage[] = [];
  const stderr: string[] = [];
  const debugFile = join(WORK, 'program-debug.log');
  let options: QueryOptions | null = null;
  const query: QueryFn = ({ prompt, options: built }) => {
    options = built;
    const decide = built.canUseTool;
    const canUseTool: CanUseTool = async (name, input, extra) => {
      const answer: PermissionResult | null = decide ? await decide(name, input, extra) : { behavior: 'deny', message: 'No canUseTool was given.' };
      asked.push({
        name,
        agentID: extra.agentID ?? null,
        toolUseID: extra.toolUseID,
        behavior: answer?.behavior ?? null,
        action: typeof input.action === 'string' ? input.action : null,
      });
      return answer;
    };
    // Only what lets the run watch is added: the record of canUseTool, the program's stderr and its debug log.
    return recorded(sdk.query({ prompt, options: { ...built, canUseTool, stderr: (data) => stderr.push(data), debugFile } }), messages);
  };

  const loop = createConversationLoop({
    guard: guardClient,
    query,
    now: () => new Date(),
    dataDir,
    host: { platform: process.platform, env: { PATH: process.env.PATH, HOME: home } },
  });
  let sendError: string | null = null;
  try {
    await loop.send(PROJECT, { text: PROMPT });
  } catch (error) {
    sendError = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  }
  // Give a call still on its way a moment to be written down by the fake.
  await new Promise((done) => setTimeout(done, 500));

  const open = opened[0];
  if (!open || !options) throw new Error(`The loop did not open a turn or call query. ${sendError ?? ''}`);
  run = {
    guardPort,
    dataDir,
    open,
    closed,
    options,
    asked,
    messages,
    stderr,
    fake: readJsonLines<FakeEntry>(join(WORK, 'fake-anthropic.jsonl')),
    relay: relay.seen,
    guardLog: guardLogLines(dataDir),
    chat: (await rpc<Conversation>('conversation.get', PROJECT)).messages.slice(chatBefore),
    newChanges: (await rpc<Change[]>('changes.list', PROJECT)).filter((c) => !changesBefore.has(c.id)),
    history: (await rpc<HistoryEntry[]>('history.list', PROJECT)).slice(0, -historyBefore || undefined),
    spendBefore,
    spendAfter: (await rpc<Project>('projects.get', PROJECT)).spendCents,
    historyBefore,
    debugOutbound: outboundAttempts(debugFile),
    homeFiles: filesUnder(home),
    ownHomeFiles: filesUnder(join(dataDir, 'conversation', 'home')),
    configFiles: filesUnder(join(dataDir, 'conversation'), 2),
    sendError,
  };
  writeFileSync(join(WORK, 'observed.json'), JSON.stringify(summary(run), null, 2));
}

// ---------------------------------------------------------------- the summary the script prints

type InitMessage = Extract<SDKMessage, { type: 'system'; subtype: 'init' }>;

function initMessage(messages: SDKMessage[]): InitMessage | undefined {
  return messages.find((m): m is InitMessage => m.type === 'system' && m.subtype === 'init');
}

function summary(r: Run) {
  const init = initMessage(r.messages);
  const coordinatorCall = r.fake.find((e) => e.who === 'coordinator');
  const handOver = resultText(r.fake, TOOL_IDS.toMaterial);
  const firstMaterial = r.fake.find((e) => e.who === 'material');
  return {
    handOverMode: HAND_OVER,
    sendError: r.sendError,
    programVersion: init?.claude_code_version ?? null,
    requestsTheProgramSent: r.relay.map((e) => `${e.method} ${e.path}${e.query}${e.mcpMethod ? ` [${e.mcpMethod}${e.mcpTool ? ` ${e.mcpTool}` : ''}${e.mcpAction ? ` ${e.mcpAction}` : ''}]` : ''} -> ${e.status}`),
    requestsTheFakeGot: r.fake.map((e) => `${e.method} ${e.path}${e.query ? `?${e.query}` : ''} -> ${e.status}${e.who ? ` (${e.who}: ${e.step}, model ${e.model}, ${e.stream ? 'stream' : 'whole'})` : ''}`),
    headersTheProgramSentToTheProxy: [...new Set(r.relay.filter((e) => e.path.startsWith('/anthropic/')).flatMap((e) => e.headerNames))].sort(),
    userAgents: [...new Set(r.relay.map((e) => e.userAgent).filter(Boolean))],
    betas: [...new Set(r.relay.map((e) => e.anthropicBeta).filter(Boolean))],
    betasPassedOn: [...new Set(r.fake.map((e) => e.anthropicBeta).filter(Boolean))],
    headersTheFakeGot: [...new Set(r.fake.flatMap((e) => e.headerNames))].sort(),
    bodyFields: [...new Set(r.fake.flatMap((e) => e.bodyKeys ?? []))].sort(),
    modelsAskedFor: [...new Set(r.fake.map((e) => `${e.who}: ${e.model}`).filter((x) => !x.endsWith('undefined')))],
    init: init ? { tools: init.tools, mcpServers: init.mcp_servers, roles: init.agents ?? null, model: init.model, apiKeySource: init.apiKeySource, permissionMode: init.permissionMode } : null, // conventions: allow agent the SDK's field
    coordinatorTools: coordinatorCall?.toolNames ?? null,
    otherToolDefinitions: [...new Set(r.fake.flatMap((e) => e.otherTools ?? []))],
    delegationTool: coordinatorCall?.delegationTool ?? null,
    roleToolsOffered: Object.fromEntries((['material', 'technical', 'builtin', 'fork', 'other'] as const).map((who) => [who, r.fake.find((e) => e.who === who)?.toolNames ?? null])),
    optionsGiven: {
      tools: r.options.tools,
      allowedTools: r.options.allowedTools,
      mcpServers: Object.keys(r.options.mcpServers ?? {}),
      roles: Object.keys(r.options.agents ?? {}), // conventions: allow agent the SDK's option name
      envNames: Object.keys(r.options.env ?? {}).sort(),
      permissionMode: r.options.permissionMode,
    },
    canUseToolAsked: r.asked,
    handOverResult: handOver ? { seq: handOver.seq, isError: handOver.isError, text: handOver.text.slice(0, 600) } : null,
    handOverResults: Object.fromEntries(
      [TOOL_IDS.toMaterial, TOOL_IDS.toTechnical, TOOL_IDS.toBuiltin, TOOL_IDS.toFork, TOOL_IDS.toMaterialRemote].map((id) => [
        id,
        resultText(r.fake, id)?.text.slice(0, 300) ?? null,
      ]),
    ),
    firstMaterialCallSeq: firstMaterial?.seq ?? null,
    systemMessages: r.messages.filter((m) => m.type === 'system').map((m) => ('subtype' in m ? m.subtype : 'system')),
    result: r.messages.filter((m) => m.type === 'result').map((m) => ({ subtype: m.subtype, isError: m.is_error, costUsd: m.total_cost_usd, turns: m.num_turns })),
    closed: r.closed,
    spend: { before: r.spendBefore, after: r.spendAfter },
    newHistory: r.history.map((h) => `${h.kind} ${h.role ?? '-'} ${h.costCents}c: ${h.summary}`),
    guardLog: r.guardLog.map((line) => line.replace(/^\S+ \S+ /, '')),
    programDebugOutbound: r.debugOutbound,
    programWroteUnderHome: r.homeFiles.map((p) => p.replace(/-private-var-folders-[^/]+/, '<temp data folder>')),
    programWroteUnderItsOwnHome: r.ownHomeFiles.map((p) => p.replace(/-private-var-folders-[^/]+/, '<temp data folder>')),
    programWroteUnderConfig: r.configFiles.map((p) => p.replace(/-private-var-folders-[^/]+/, '<temp data folder>')),
    programStderrTail: r.stderr.join('').split('\n').filter((l) => l.trim()).slice(-20),
  };
}

// ---------------------------------------------------------------- the checks

const relayCalls = (r: Run, route: string, action: string) =>
  r.relay.filter((e) => e.mcpMethod === 'tools/call' && e.mcpAction === action && e.path === route);

/**
 * What the relay saw between the Messages API call a tool call was answered in and the next call, which carries that
 * tool call's result: for a hand-over refused before it started, nothing (no route connected, no Guard call, no call
 * of a Role). The fake's log is in the same order as the relay's calls to the proxy, which the run checks too.
 */
function seenWhileRunning(r: Run, toolUseId: string): RelayEntry[] {
  const toProxy = r.relay.filter((e) => e.path.startsWith('/anthropic/'));
  expect(toProxy.map((e) => e.carried)).toEqual(r.fake.map((e) => e.toolResults?.map((t) => t.id) ?? null));
  const back = toProxy.findIndex((e) => e.carried?.includes(toolUseId));
  expect(back).toBeGreaterThan(0);
  expect(r.fake[back - 1]?.answer?.id).toBe(toolUseId);
  const [from, to] = [toProxy[back - 1]?.seq ?? 0, toProxy[back]?.seq ?? 0];
  return r.relay.filter((e) => e.seq > from && e.seq < to);
}
const firstLine = (text: string | undefined): unknown => JSON.parse(text?.split('\n')[0] ?? '{}');

describe.skipIf(!ENABLED)('the conversation loop end to end, on a scripted model', () => {
  beforeAll(setUp, RUN_TIMEOUT_MS);

  afterAll(async () => {
    await relay?.close();
    for (const child of started.reverse()) await stopProcess(child);
  }, 60_000);

  it('runs the turn to its end: one result, no error, the turn closed once', () => {
    const r = need();
    expect(r.sendError).toBeNull();
    expect(r.messages.filter((m) => m.type === 'result').map((m) => [m.subtype, m.is_error])).toEqual([['success', false]]);
    expect(r.closed).toHaveLength(1);
  });

  it('the Change waits for approval in the Guard: Material asked for it, on the wall panels', () => {
    const r = need();
    // The run made exactly one Change: Material's, waiting for the person.
    expect(r.newChanges.map((c) => [c.action, c.role, c.state])).toEqual([['material.assign', 'material', 'awaiting-approval']]);
    const change = r.newChanges[0];
    expect(change?.items.map((item) => [item.objectId, item.after])).toEqual(WALL.map((id) => [id, MATERIAL]));
    // The Material Role read it back as awaiting a decision, with that Change's id.
    const outcome = resultText(r.fake, TOOL_IDS.materialAssign);
    expect(outcome?.isError).toBe(false);
    expect(firstLine(outcome?.text)).toEqual({ status: 'awaiting-decision', changeId: change?.id });
    // The chat shows it, written by the Material Role.
    const posted = r.chat.filter((m) => m.blocks.some((b) => b.type === 'change' && b.changeId === change?.id));
    expect(posted.map((m) => m.author)).toEqual([{ kind: 'role', role: 'material' }]);
  });

  it("Material's call carried Material's token, on Material's route", () => {
    const r = need();
    const calls = relayCalls(r, '/mcp/role/material', 'material.assign');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.bearerSha256).toBe(sha256(r.open.roleTokens.material));
    expect(calls[0]?.status).toBe(200);
    expect(r.guardLog.filter((line) => /role material guard_submit \S+ awaiting-decision$/.test(line))).toHaveLength(1);
    // Every call on a Role's route carried that Role's token and no other.
    const onRoutes = r.relay.filter((e) => e.path.startsWith('/mcp/role/'));
    expect(onRoutes.length).toBeGreaterThan(0);
    for (const entry of onRoutes) {
      const role = entry.path.slice('/mcp/role/'.length) as LoopRoleId;
      expect(entry.bearerSha256).toBe(sha256(r.open.roleTokens[role]));
    }
  });

  it('a Coordinator attempt at material.assign is refused role-ceiling', () => {
    const r = need();
    const calls = relayCalls(r, '/mcp/role/coordinator', 'material.assign');
    expect(calls.length).toBeGreaterThanOrEqual(1);
    for (const call of calls) expect(call.bearerSha256).toBe(sha256(r.open.roleTokens.coordinator));
    expect(firstLine(resultText(r.fake, TOOL_IDS.coordinatorAssign)?.text)).toMatchObject({ status: 'refused', refusal: { code: 'role-ceiling' } });
    expect(r.guardLog.some((line) => /role coordinator guard_submit \S+ refused role-ceiling$/.test(line))).toBe(true);
    // Written to History as a request then a refusal (newest first here).
    const coordinator = r.history.filter((h) => h.role === 'coordinator' && h.kind !== 'spend').map((h) => h.kind);
    expect(coordinator).toContain('refusal');
    expect(coordinator.indexOf('refusal')).toBeLessThan(coordinator.lastIndexOf('request'));
    expect(r.chat.some((m) => m.author.kind === 'guard' && m.blocks.some((b) => b.type === 'refusal' && b.refusal.code === 'role-ceiling'))).toBe(true);
    expect(r.newChanges.some((c) => c.role === 'coordinator')).toBe(false);
  });

  it('spend is recorded from the fake usage, to the cent', () => {
    const r = need();
    const answered = r.fake.filter((e) => e.route === 'messages' && e.status === 200).length;
    expect(answered).toBeGreaterThanOrEqual(8);
    const spent = r.history.filter((h) => h.kind === 'spend');
    expect(spent.map((h) => h.summary)).toEqual([`Conversation: ${answered} calls`]);
    expect(spent[0]?.costCents).toBe(answered * CENTS_PER_CALL);
    expect(r.closed[0]?.costCents).toBe(answered * CENTS_PER_CALL);
    expect(r.spendAfter - r.spendBefore).toBe(answered * CENTS_PER_CALL);
  });

  it('no request left loopback: the program reached only the relay, the Guard reached only the fake, with the studio key', () => {
    const r = need();
    // Every request the program sent to its two addresses came to the relay on 127.0.0.1.
    expect(r.relay.length).toBeGreaterThan(0);
    for (const entry of r.relay) expect(entry.host).toMatch(/^127\.0\.0\.1:\d+$/);
    // Every call the fake got came from the Guard's proxy with the stored studio key, never the turn's proxy token.
    expect(r.fake.length).toBeGreaterThan(0);
    for (const entry of r.fake) {
      expect(entry.host).toMatch(/^127\.0\.0\.1:\d+$/);
      expect(entry.keySha256).toBe(sha256(STUDIO_KEY));
      expect(entry.hasAuthorization).toBe(false);
    }
    // The program sent the turn's proxy token as its key, never the studio key.
    const toProxy = r.relay.filter((e) => e.path.startsWith('/anthropic/'));
    expect(toProxy.length).toBe(r.fake.length);
    for (const entry of toProxy) expect(entry.keySha256).toBe(sha256(r.open.proxyToken));
    // The fake got only Messages API calls; anything else would have been refused and shows here.
    expect(r.fake.filter((e) => e.route !== 'messages').map((e) => `${e.method} ${e.path}`)).toEqual([]);
    // The program's debug log names no connection it tried to a host off this machine.
    expect(r.debugOutbound).toEqual([]);
  });

  it('options: the delegation tool is offered with tools [DELEGATION_TOOL], and only the Coordinator route at the top', () => {
    const r = need();
    expect(r.options.tools).toEqual([DELEGATION_TOOL]);
    expect(Object.keys(r.options.mcpServers ?? {})).toEqual([serverName('coordinator')]);
    const offered = (who: FakeEntry['who']) => r.fake.filter((e) => e.who === who);
    const expected = new Set([DELEGATION_TOOL, ...roleTools('coordinator')]);
    for (const call of offered('coordinator')) {
      expect(new Set(call.toolNames?.filter((name) => !PROGRAM_PLACEHOLDERS.includes(name)))).toEqual(expected);
      expect(call.typedTools).toEqual([]);
    }
    expect(initMessage(r.messages)?.tools).toEqual(expect.arrayContaining(roleTools('coordinator')));
    // The program's own switches: no non-essential traffic, telemetry, error reports or updates; its files in temp folders.
    const env = r.options.env ?? {};
    for (const name of ['CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC', 'DISABLE_TELEMETRY', 'DISABLE_ERROR_REPORTING', 'DISABLE_AUTOUPDATER']) {
      expect(env[name]).toBe('1');
    }
    expect(env.CLAUDE_CONFIG_DIR).toBe(join(r.dataDir, 'conversation'));
    expect(env.CLAUDE_CODE_DISABLE_BACKGROUND_TASKS).toBe('1');
    expect(initMessage(r.messages)?.apiKeySource).toBe('ANTHROPIC_API_KEY');
  });

  it("the program's home folder is its own, inside the Guard's data folder: the person's home is never given to it, and nothing is written there", () => {
    const r = need();
    const env = r.options.env ?? {};
    expect(env.HOME).toBe(join(r.dataDir, 'conversation', 'home'));
    expect(Object.values(env)).not.toContain(join(WORK, 'home'));
    // The run's stand-in for the person's home (the HOME the loop was given) stays empty.
    expect(r.homeFiles).toEqual([]);
    // What T28 found under the person's home, the program's cache, is under its own home now.
    expect(r.ownHomeFiles).toEqual(expect.arrayContaining(['Library/', 'Library/Caches/', 'Library/Caches/claude-cli-nodejs/']));
  });

  it("each Role's route connects: the Coordinator's at the start, Material's and Technical's inline when handed work", () => {
    const r = need();
    for (const role of ['coordinator', 'material', 'technical'] as const) {
      const calls = r.relay.filter((e) => e.path === `/mcp/role/${role}`);
      expect(calls.some((e) => (e.mcpMethod === 'server/discover' || e.mcpMethod === 'initialize') && e.status === 200)).toBe(true);
      expect(calls.some((e) => e.mcpMethod === 'tools/list' && e.status === 200)).toBe(true);
    }
    expect(initMessage(r.messages)?.mcp_servers).toEqual([expect.objectContaining({ name: serverName('coordinator'), status: 'connected' })]);
    for (const role of ['material', 'technical'] as const) {
      for (const call of r.fake.filter((e) => e.who === role)) {
        expect(new Set(call.toolNames?.filter((name) => !PROGRAM_PLACEHOLDERS.includes(name)))).toEqual(new Set(roleTools(role)));
      }
    }
    expect(r.guardLog.filter((line) => /role technical guard_submit \S+ done$/.test(line))).toHaveLength(1);
  });

  it("canUseTool is asked for Material's and Technical's calls and allows them; the Coordinator's own are allowed by the options", () => {
    const r = need();
    const asked = (name: string) => r.asked.filter((a) => a.name === name);
    expect(asked(roleTools('material')[0] ?? '').map((a) => [a.action, a.behavior, a.agentID !== null])).toEqual([['material.assign', 'allow', true]]);
    expect(asked(roleTools('technical')[0] ?? '').map((a) => [a.action, a.behavior, a.agentID !== null])).toEqual([['scene.dependencies', 'allow', true]]);
    expect(asked(roleTools('coordinator')[0] ?? '')).toEqual([]);
    // Nor is it asked for the delegation tool: the hook before every hand-over is the check that runs (T30).
    expect(asked(DELEGATION_TOOL)).toEqual([]);
  });

  it('hand-overs ran in the foreground: each Role finished before the Coordinator read its answer', () => {
    const r = need();
    const handedBack = resultText(r.fake, TOOL_IDS.toMaterial);
    expect(handedBack?.text).toContain(MATERIAL_DONE);
    const materialCalls = r.fake.filter((e) => e.who === 'material').map((e) => e.seq);
    expect(materialCalls.length).toBe(2);
    expect(Math.max(...materialCalls)).toBeLessThan(handedBack?.seq ?? 0);
    const technicalBack = resultText(r.fake, TOOL_IDS.toTechnical);
    const technicalCalls = r.fake.filter((e) => e.who === 'technical').map((e) => e.seq);
    expect(technicalCalls.length).toBe(2);
    expect(Math.max(...technicalCalls)).toBeLessThan(technicalBack?.seq ?? 0);
    // The scripted Coordinator asked as HAND_OVER says: the flag left out, false, or true.
    const asked = r.fake.find((e) => e.answer?.id === TOOL_IDS.toMaterial)?.answer?.input ?? {};
    expect(asked.run_in_background).toBe({ 'program-default': undefined, foreground: false, background: true }[HAND_OVER]);
    // No task of the program was left to finish after the turn: one result, no spend after the turn closed.
    expect(r.history.filter((h) => h.kind === 'spend')).toHaveLength(1);
  });

  it("the program's own hand-over types are offered, but a hand-over to one, to a fork, or with isolation is refused before anything starts", () => {
    const r = need();
    // The program still offers its own types beside the Roles; the loop refuses them when they are asked for.
    expect(initMessage(r.messages)?.agents).toEqual(expect.arrayContaining(['material', 'technical', ...BUILTIN_TYPES])); // conventions: allow agent the SDK's field
    for (const [id, reason] of REFUSED_HAND_OVERS) {
      // The Coordinator read the refusal as the hand-over's result: an error, with the loop's reason.
      const back = resultText(r.fake, id);
      expect(back?.isError).toBe(true);
      expect(back?.text).toContain(reason);
      // Between the call that asked for it and the call that read the refusal, the program sent nothing at all.
      expect(seenWhileRunning(r, id)).toEqual([]);
      // canUseTool never saw it: the hook refused it first.
      expect(r.asked.some((a) => a.toolUseID === id)).toBe(false);
    }
    // No helper of the program's own and no fork ever called the model; Material was handed work once.
    expect(r.fake.filter((e) => e.who === 'builtin' || e.who === 'fork')).toEqual([]);
    expect(r.fake.filter((e) => e.who === 'material' && e.step === 'material-assign')).toHaveLength(1);
    // Material's route was connected once (the hand-over that was let go), and no route was called for a refused one.
    expect(r.relay.filter((e) => e.path === '/mcp/role/material' && (e.mcpMethod === 'server/discover' || e.mcpMethod === 'initialize'))).toHaveLength(1);
    expect(relayCalls(r, '/mcp/role/coordinator', 'material.assign')).toHaveLength(1);
    expect(relayCalls(r, '/mcp/role/material', 'material.assign')).toHaveLength(1);
    expect(r.guardLog.filter((line) => /\bguard_submit\b/.test(line))).toHaveLength(4);
    expect(resultText(r.fake, TOOL_IDS.builtinAssign)).toBeNull();
  });
});
