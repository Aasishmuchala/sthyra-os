// The wire client for the Guard's HTTP protocol. Used by the Electron main process and by test-support.

import type { GuardDescription, WireReply } from '../src/guard/bridge';
import type { GuardEvent } from '../src/guard/types';

export interface WireTransportOptions {
  baseUrl: string;
  headers?: Record<string, string>;
}

export interface WireTransport {
  describe(): Promise<GuardDescription>;
  invoke(method: string, args: unknown[]): Promise<WireReply>;
  subscribe(listener: (event: GuardEvent) => void): () => void;
}

const RECONNECT_MS = 1000;

export function createWireTransport({ baseUrl, headers = {} }: WireTransportOptions): WireTransport {
  const root = baseUrl.replace(/\/+$/, '');

  async function describe(): Promise<GuardDescription> {
    const response = await fetch(`${root}/rpc/_describe`, { headers });
    return (await response.json()) as GuardDescription;
  }

  async function invoke(method: string, args: unknown[]): Promise<WireReply> {
    const response = await fetch(`${root}/rpc/${method}`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ args }),
    });
    try {
      return (await response.json()) as WireReply;
    } catch {
      return { ok: false, error: { code: 'invalid-state', message: 'The Guard could not finish this request. Look at Changes and History for what it made.' } };
    }
  }

  function subscribe(listener: (event: GuardEvent) => void): () => void {
    const controller = new AbortController();
    const run = async () => {
      while (!controller.signal.aborted) {
        try {
          const response = await fetch(`${root}/events`, { headers, signal: controller.signal });
          if (response.body) {
            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';
            for (;;) {
              const { done, value } = await reader.read();
              if (done) break;
              buffer += decoder.decode(value, { stream: true });
              let cut = buffer.indexOf('\n\n');
              while (cut >= 0) {
                const block = buffer.slice(0, cut);
                buffer = buffer.slice(cut + 2);
                cut = buffer.indexOf('\n\n');
                const lines = block.split('\n');
                if (!lines.includes('event: guard')) continue;
                const data = lines.find((line) => line.startsWith('data: '));
                if (!data) continue;
                try {
                  listener(JSON.parse(data.slice(6)) as GuardEvent);
                } catch {
                  // A malformed event is dropped.
                }
              }
            }
          }
        } catch {
          if (controller.signal.aborted) return;
        }
        if (controller.signal.aborted) return;
        await new Promise((resolve) => setTimeout(resolve, RECONNECT_MS));
      }
    };
    void run();
    return () => controller.abort();
  }

  return { describe, invoke, subscribe };
}
