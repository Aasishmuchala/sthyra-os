// The main-process side of `window.sthyra`: IPC handlers that answer only this window's own page, forward allowed
// methods to the Guard over the wire (app/shared/guardWire.ts) with the app secret, and pass the Guard's events on.
// The window never reaches `tools.*` (the AI's surface is MCP only) or the app-internal methods (plan C7).
// In carrier mode, with the studio key stored, free text sent to the conversation goes to the conversation loop
// (conversation/loop.ts) instead of the Guard; everything else, and every other mode, goes to the Guard.

import { readFileSync } from 'node:fs';
import { createWireTransport, type WireTransport, type WireTransportOptions } from '../shared/guardWire.js';
import type { GuardDescription, GuardProcessState, WireReply } from '../src/guard/bridge.js';
import { GuardError, type AttachmentInput, type GuardEvent } from '../src/guard/types.js';
import { STOPPED } from './conversation/blocks.js';
import type { ConversationGuard } from './conversation/types.js';
import { conversationGuardOver } from './conversationGuard.js';
import type { GuardFlag } from './paths.js';

/** IPC channel names. preload.cts repeats them (a sandboxed preload cannot import); a test keeps the two equal. */
export const CHANNELS = {
  describe: 'sthyra:describe',
  invoke: 'sthyra:invoke',
  pickFile: 'sthyra:pick-file',
  pickFolder: 'sthyra:pick-folder',
  event: 'sthyra:event',
  guardState: 'sthyra:guard-state',
  rendered: 'sthyra:rendered',
} as const;

/** Plan C7's app-internal methods, refused to the window even before contract/guard-app-internal.methods.json exists. */
export const APP_INTERNAL_METHODS: readonly string[] = [
  'ai.openTurn',
  'ai.closeTurn',
  'conversation.appendMessage',
  'conversation.sdkSession',
  'conversation.setSdkSession',
];

/** The studio key the conversation loop needs (C8): with it stored, carrier mode sends free text to the loop. */
export const CONVERSATION_KEY = 'key-anthropic';

const METHOD_NAME = /^[A-Za-z][A-Za-z0-9]*\.[A-Za-z][A-Za-z0-9]*$/;
const NO_SUCH_METHOD: WireReply = { ok: false, error: { code: 'not-found', message: 'The Guard has no such method.' } };

export interface FrameLike {
  processId: number;
  routingId: number;
  url: string;
}

export interface SenderEvent {
  sender: unknown;
  senderFrame: FrameLike | null;
}

export interface IpcMainLike {
  handle(channel: string, listener: (event: SenderEvent, ...args: unknown[]) => unknown): void;
  removeHandler(channel: string): void;
}

export interface FileDialogOptions {
  title: string;
  filters?: { name: string; extensions: string[] }[];
  properties: ('openFile' | 'openDirectory')[];
}

export interface BridgeOptions {
  mode: GuardFlag;
  ipc: IpcMainLike;
  /** True only for this window's main frame showing the app's own page. */
  isTrustedSender(event: SenderEvent): boolean;
  /** Null in sample mode: the sample Guard runs inside the window. */
  guard: { ready(): Promise<{ baseUrl: string; secret: string }> } | null;
  appInternalMethods: ReadonlySet<string>;
  /** Sends to the window, if it is still open. */
  send(channel: string, payload: unknown): void;
  showOpenDialog(options: FileDialogOptions): Promise<{ canceled: boolean; filePaths: string[] }>;
  createTransport?(options: WireTransportOptions): WireTransport;
  /** Carrier mode: makes the conversation loop over a Guard. Absent in sample and stand-in modes. */
  createConversationLoop?(guard: ConversationGuard): ConversationHookup;
}

/** The part of the conversation loop the bridge calls (conversation/loop.ts `ConversationLoop`). */
export interface ConversationHookup {
  send(projectId: string, input: { text: string; attachments?: AttachmentInput[] }): Promise<void>;
}

export interface Bridge {
  /** A Guard answered (first start, restart, or found running): talk to it and take its events from now on. */
  connect(endpoint: { baseUrl: string; secret: string }): void;
  reportState(state: GuardProcessState): void;
  dispose(): void;
}

/** Whether the window may call `method`: listed by this Guard, and neither `tools.*` nor app-internal. */
export function windowMayCall(method: unknown, description: GuardDescription | null, appInternal: ReadonlySet<string>): method is string {
  if (typeof method !== 'string' || !METHOD_NAME.test(method)) return false;
  const member = method.slice(0, method.indexOf('.'));
  // `ai.*` is not a GuardClient member: every method under it is the main process's own (C7, T24).
  if (member === 'tools' || member === 'ai') return false;
  if (appInternal.has(method)) return false;
  return !!description && description.methods.includes(method);
}

/**
 * Whether `conversation.send` goes to the conversation loop: free text (no scripted `suggestionId`), in carrier mode,
 * with the studio key present in `settings.get().keys`. In sample and stand-in modes the Guard answers, whose world's
 * keys are only shown.
 */
export function sendGoesToLoop(mode: GuardFlag, input: unknown, keys: unknown): boolean {
  if (mode !== 'carrier' || !isRecord(input)) return false;
  if (typeof input.suggestionId === 'string' && input.suggestionId !== '') return false;
  return Array.isArray(keys) && keys.some((key) => isRecord(key) && key.id === CONVERSATION_KEY && key.present === true);
}

/** The loop's own answer to the window, as the Guard would give it: a refusal keeps its code and sentence. */
function loopReply(error: unknown): WireReply {
  if (error instanceof GuardError) return { ok: false, error: { code: error.code, message: error.message, details: error.details } };
  return { ok: false, error: { code: 'invalid-state', message: STOPPED } };
}

/** The description the window builds its Guard from: only what it may call. */
export function windowDescription(description: GuardDescription, appInternal: ReadonlySet<string>): GuardDescription {
  return {
    source: description.source,
    demo: description.demo,
    clock: { fixedAt: description.clock.fixedAt, offsetMs: description.clock.offsetMs },
    methods: description.methods.filter((method) => windowMayCall(method, description, appInternal)),
  };
}

/** The window's sender check: the same frame as the window's main frame, showing a page under `pagePrefix`. */
export function senderIsWindow(event: SenderEvent, contents: { mainFrame: FrameLike }, pagePrefix: string): boolean {
  const frame = event.senderFrame;
  if (!frame || event.sender !== contents) return false;
  const main = contents.mainFrame;
  return frame.processId === main.processId && frame.routingId === main.routingId && frame.url.startsWith(pagePrefix);
}

/** C7's list plus every name in contract/guard-app-internal.methods.json (`{ "methods": [...] }` or a bare list). */
export function readAppInternalMethods(file: string): Set<string> {
  const names = new Set(APP_INTERNAL_METHODS);
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as unknown;
    const list = Array.isArray(parsed) ? parsed : (parsed as { methods?: unknown } | null)?.methods;
    if (Array.isArray(list)) for (const name of list) if (typeof name === 'string') names.add(name);
  } catch {
    // Not written yet: C7's list stands.
  }
  return names;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function dialogTitle(raw: unknown, fallback: string): string {
  return isRecord(raw) && typeof raw.title === 'string' && raw.title.trim() ? raw.title.slice(0, 200) : fallback;
}

function dialogFilters(raw: unknown): FileDialogOptions['filters'] {
  if (!isRecord(raw) || !Array.isArray(raw.filters)) return undefined;
  const filters = raw.filters
    .filter((f): f is { name: string; extensions: unknown[] } => isRecord(f) && typeof f.name === 'string' && Array.isArray(f.extensions))
    .map((f) => ({
      name: f.name.slice(0, 100),
      extensions: f.extensions.filter((e): e is string => typeof e === 'string' && /^(\*|[A-Za-z0-9]{1,16})$/.test(e)),
    }))
    .filter((f) => f.extensions.length > 0);
  return filters.length ? filters : undefined;
}

export function createBridge(options: BridgeOptions): Bridge {
  const { mode, ipc, isTrustedSender, guard, appInternalMethods, send, showOpenDialog } = options;
  const makeTransport = options.createTransport ?? createWireTransport;

  let current: {
    key: string;
    transport: WireTransport;
    description: Promise<GuardDescription> | null;
    loop: ConversationHookup | null;
  } | null = null;
  let stopEvents: (() => void) | null = null;

  function transportFor(endpoint: { baseUrl: string; secret: string }) {
    const key = `${endpoint.baseUrl} ${endpoint.secret}`;
    if (current?.key !== key) {
      current = {
        key,
        transport: makeTransport({ baseUrl: endpoint.baseUrl, headers: { authorization: `Bearer ${endpoint.secret}` } }),
        description: null,
        loop: null,
      };
    }
    return current;
  }

  async function guardDescription() {
    if (!guard) throw new Error('The sample Guard runs inside the window.');
    const entry = transportFor(await guard.ready());
    entry.description ??= entry.transport.describe().catch((error: unknown) => {
      if (current === entry) entry.description = null;
      throw error;
    });
    return { entry, transport: entry.transport, description: await entry.description };
  }

  /** Carrier mode, studio key stored, free text: the loop runs the turn. Null when the Guard answers instead. */
  async function loopFor(entry: NonNullable<typeof current>, args: unknown[]): Promise<ConversationHookup | null> {
    if (mode !== 'carrier' || !options.createConversationLoop) return null;
    const [projectId, input] = args;
    if (typeof projectId !== 'string' || !isRecord(input)) return null;
    // An empty message is the Guard's to refuse, in its own words.
    const text = typeof input.text === 'string' ? input.text.trim() : '';
    if (!text && !(Array.isArray(input.attachments) && input.attachments.length > 0)) return null;
    let keys: unknown = null;
    try {
      const settings = await entry.transport.invoke('settings.get', []);
      keys = settings.ok && isRecord(settings.value) ? settings.value.keys : null;
    } catch {
      return null;
    }
    if (!sendGoesToLoop(mode, input, keys)) return null;
    entry.loop ??= options.createConversationLoop(conversationGuardOver((method, methodArgs) => entry.transport.invoke(method, methodArgs)));
    return entry.loop;
  }

  function refuseStranger(event: SenderEvent) {
    if (!isTrustedSender(event)) throw new Error('Refused: this call did not come from the Sthyra OS window.');
  }

  ipc.handle(CHANNELS.describe, async (event) => {
    refuseStranger(event);
    const { description } = await guardDescription();
    return windowDescription(description, appInternalMethods);
  });

  ipc.handle(CHANNELS.invoke, async (event, method, args): Promise<WireReply> => {
    refuseStranger(event);
    if (mode === 'sample' || !guard) return NO_SUCH_METHOD;
    if (!Array.isArray(args)) return { ok: false, error: { code: 'invalid-input', message: 'The Guard could not read this request.' } };
    let connection: Awaited<ReturnType<typeof guardDescription>>;
    try {
      connection = await guardDescription();
    } catch {
      return { ok: false, error: { code: 'invalid-state', message: 'The Guard is not running. Wait for it to start again.' } };
    }
    if (!windowMayCall(method, connection.description, appInternalMethods)) return NO_SUCH_METHOD;
    if (method === 'conversation.send') {
      const loop = await loopFor(connection.entry, args);
      if (loop) {
        const input = args[1] as { text?: unknown; attachments?: unknown };
        try {
          await loop.send(args[0] as string, {
            text: typeof input.text === 'string' ? input.text : '',
            attachments: Array.isArray(input.attachments) ? (input.attachments as AttachmentInput[]) : [],
          });
          return { ok: true };
        } catch (error) {
          return loopReply(error);
        }
      }
    }
    try {
      return await connection.transport.invoke(method, args);
    } catch {
      // The Guard went away mid-call: what it did is not known here (C2's sentence for an unfinished request).
      return { ok: false, error: { code: 'invalid-state', message: 'The Guard could not finish this request. Look at Changes and History for what it made.' } };
    }
  });

  ipc.handle(CHANNELS.pickFile, async (event, raw) => {
    refuseStranger(event);
    const result = await showOpenDialog({ title: dialogTitle(raw, 'Choose a file'), filters: dialogFilters(raw), properties: ['openFile'] });
    return result.canceled || !result.filePaths.length ? null : result.filePaths[0];
  });

  ipc.handle(CHANNELS.pickFolder, async (event, raw) => {
    refuseStranger(event);
    const result = await showOpenDialog({ title: dialogTitle(raw, 'Choose a folder'), properties: ['openDirectory'] });
    return result.canceled || !result.filePaths.length ? null : result.filePaths[0];
  });

  return {
    connect(endpoint) {
      if (!guard) return;
      const entry = transportFor(endpoint);
      stopEvents?.();
      stopEvents = entry.transport.subscribe((guardEvent: GuardEvent) => send(CHANNELS.event, guardEvent));
    },
    reportState(state) {
      send(CHANNELS.guardState, state);
    },
    dispose() {
      stopEvents?.();
      stopEvents = null;
      for (const channel of [CHANNELS.describe, CHANNELS.invoke, CHANNELS.pickFile, CHANNELS.pickFolder]) ipc.removeHandler(channel);
    },
  };
}
