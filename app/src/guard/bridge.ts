// The preload API the Electron shell exposes as `window.sthyra`. Types only: the renderer never opens a connection itself.

import type { GuardEvent, GuardErrorCode } from './types';

/** What `GET /rpc/_describe` answers. */
export interface GuardDescription {
  source: 'stand-in' | 'max';
  demo: boolean;
  clock: { fixedAt: string | null; offsetMs: number };
  /** `member.method` for every method this Guard answers in this mode. */
  methods: string[];
}

export type WireReply =
  | { ok: true; value?: unknown }
  | { ok: false; error: { code: GuardErrorCode; message: string; details?: { objectNames?: string[]; [key: string]: unknown } } };

export type GuardProcessState = 'starting' | 'ready' | 'restarting' | 'stopped';

export interface SthyraBridge {
  mode: 'sample' | 'stand-in' | 'carrier';
  describe(): Promise<GuardDescription>;
  invoke(method: string, args: unknown[]): Promise<WireReply>;
  onEvent(listener: (event: GuardEvent) => void): () => void;
  onGuardState(listener: (state: GuardProcessState) => void): () => void;
  pickFile(options: { title: string; filters?: { name: string; extensions: string[] }[] }): Promise<string | null>;
  pickFolder(options: { title: string }): Promise<string | null>;
}

declare global {
  interface Window {
    sthyra?: SthyraBridge;
  }
}
