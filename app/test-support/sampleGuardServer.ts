// The test-server protocol (C2) over sample Guards, one per world. It proves the wire client and the parity harness
// before any Python exists, and is the `loopback` mode of the parity run. Binds 127.0.0.1 only.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { createSampleGuard } from '../src/guard/sample';
import type { SampleGuard, SampleGuardOptions } from '../src/guard/client';
import { GuardError, type GuardEvent } from '../src/guard/types';

interface World {
  guard: SampleGuard;
  options: { now: string | null };
}

export interface SampleGuardServer {
  port: number;
  url: string;
  close(): Promise<void>;
}

/** `member.method` for every function of every member, in sorted order. */
export function listMethods(guard: object): string[] {
  const out: string[] = [];
  for (const [member, value] of Object.entries(guard)) {
    if (member === 'now' || member === 'subscribe' || !value || typeof value !== 'object') continue;
    for (const [name, fn] of Object.entries(value)) if (typeof fn === 'function') out.push(`${member}.${name}`);
  }
  return out.sort();
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      try {
        resolve(text ? JSON.parse(text) : {});
      } catch (error) {
        reject(error);
      }
    });
    req.on('error', reject);
  });
}

export async function startSampleGuardServer(port = 0): Promise<SampleGuardServer> {
  const worlds = new Map<string, World>();

  const worldOf = (req: IncomingMessage): World | undefined => worlds.get(String(req.headers['x-sthyra-world'] ?? ''));

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const path = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;

    if (req.method === 'POST' && path === '/_test/worlds') {
      const body = (await readBody(req)) as Partial<SampleGuardOptions> & { now?: string };
      const fixed = typeof body.now === 'string' ? body.now : null;
      const options: SampleGuardOptions = { latencyMs: 0 };
      if (typeof body.applyStepMs === 'number') options.applyStepMs = body.applyStepMs;
      if (fixed) options.now = () => new Date(fixed);
      if (body.initialTheme) options.initialTheme = body.initialTheme;
      if (typeof body.setupComplete === 'boolean') options.setupComplete = body.setupComplete;
      if (Array.isArray(body.failAreas)) options.failAreas = body.failAreas;
      const worldId = randomUUID();
      worlds.set(worldId, { guard: createSampleGuard(options), options: { now: fixed } });
      return send(res, 200, { worldId });
    }
    const drop = path.match(/^\/_test\/worlds\/([^/]+)$/);
    if (req.method === 'DELETE' && drop) {
      worlds.delete(drop[1]);
      return send(res, 200, { ok: true });
    }
    if (req.method === 'GET' && path === '/health') return send(res, 200, { ok: true, applying: false, mode: 'stand-in' });

    const world = worldOf(req);
    if (path === '/events' && req.method === 'GET') {
      if (!world) return send(res, 404, { ok: false, error: { code: 'not-found', message: 'The Guard has no such world.' } });
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      res.write(': open\n\n');
      const stop = world.guard.subscribe((event: GuardEvent) => {
        res.write(`event: guard\ndata: ${JSON.stringify(event)}\n\n`);
      });
      req.on('close', stop);
      return;
    }
    if (path === '/rpc/_describe' && req.method === 'GET') {
      if (!world) return send(res, 404, { ok: false, error: { code: 'not-found', message: 'The Guard has no such world.' } });
      return send(res, 200, {
        source: 'stand-in',
        demo: true,
        clock: { fixedAt: world.options.now, offsetMs: 0 },
        methods: listMethods(world.guard),
      });
    }
    const rpc = path.match(/^\/rpc\/([^/.]+)\.([^/]+)$/);
    if (rpc && req.method === 'POST') {
      const notFound = { ok: false, error: { code: 'not-found', message: 'The Guard has no such method.' } };
      if (!world) return send(res, 404, notFound);
      const member = (world.guard as unknown as Record<string, Record<string, unknown> | undefined>)[rpc[1]];
      const fn = member && typeof member === 'object' ? member[rpc[2]] : undefined;
      if (rpc[1] === 'now' || rpc[1] === 'subscribe' || typeof fn !== 'function') return send(res, 404, notFound);
      try {
        const body = (await readBody(req)) as { args?: unknown[] };
        const args = (body.args ?? []).map((arg) => (arg === null ? undefined : arg));
        const value = await (fn as (...a: unknown[]) => unknown).apply(member, args);
        return send(res, 200, value === undefined ? { ok: true } : { ok: true, value });
      } catch (error) {
        if (error instanceof GuardError) {
          const reply: { ok: false; error: { code: string; message: string; details?: unknown } } = {
            ok: false,
            error: { code: error.code, message: error.message },
          };
          if (error.details) reply.error.details = error.details;
          return send(res, error.code === 'not-found' ? 404 : 400, reply);
        }
        return send(res, 500, {
          ok: false,
          error: { code: 'invalid-state', message: 'The Guard could not finish this request. Look at Changes and History for what it made.' },
        });
      }
    }
    return send(res, 404, { ok: false, error: { code: 'not-found', message: 'The Guard has no such method.' } });
  }

  const server: Server = createServer((req, res) => {
    handle(req, res).catch(() => {
      if (!res.headersSent) send(res, 500, { ok: false, error: { code: 'invalid-state', message: 'The Guard could not finish this request. Look at Changes and History for what it made.' } });
      else res.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  const bound = (server.address() as AddressInfo).port;
  return {
    port: bound,
    url: `http://127.0.0.1:${bound}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
