// The window's two schemes. `sthyra-app://bundle/…` serves the built renderer from its own folder, with the CSP on every
// answer; `sthyra-media://guard/<path>` proxies to the Guard's `/media/<path>` with the app secret, so the page shows
// the Guard's pictures without ever holding the secret. No Electron import: tests call these with plain Requests.

import { readFile, realpath } from 'node:fs/promises';
import { extname, isAbsolute, join, relative, sep } from 'node:path';
import { APP_HOST, APP_SCHEME, MEDIA_SCHEME } from './paths.js';

export const MEDIA_HOST = 'guard';

/**
 * The built renderer: its own scripts, styles and fonts (Vite inlines the smallest font files as `data:`), pictures
 * and clips also from the Guard, the page's own previews (`blob:`); nothing else, and no network.
 */
export const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  `img-src 'self' ${MEDIA_SCHEME}: data: blob:`,
  "font-src 'self' data:",
  "connect-src 'none'",
  `media-src 'self' ${MEDIA_SCHEME}:`,
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-src 'none'",
  "object-src 'none'",
  "frame-ancestors 'none'",
].join('; ');

/** With `--dev-url`: Vite's dev server needs its inline preamble and its hot-reload socket on this machine. */
export function devCsp(devOrigin: string): string {
  const socket = devOrigin.replace(/^http:/, 'ws:');
  return [
    "default-src 'none'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' ${MEDIA_SCHEME}: data: blob:`,
    "font-src 'self' data:",
    `connect-src 'self' ${socket}`,
    `media-src 'self' ${MEDIA_SCHEME}:`,
    "base-uri 'none'",
    "form-action 'none'",
    "frame-src 'none'",
    "object-src 'none'",
  ].join('; ');
}

/** For `protocol.registerSchemesAsPrivileged`, before the app is ready. */
export const SCHEME_PRIVILEGES = [
  { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
  { scheme: MEDIA_SCHEME, privileges: { standard: true, secure: true, stream: true } },
];

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.map': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.txt': 'text/plain; charset=utf-8',
};

/** The path segments of a URL on `scheme://host/`, decoded; null when any segment could leave the folder. */
function safeSegments(url: string, scheme: string, host: string): string[] | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== `${scheme}:` || parsed.hostname !== host) return null;
  const segments: string[] = [];
  for (const raw of parsed.pathname.split('/').slice(1)) {
    let segment: string;
    try {
      segment = decodeURIComponent(raw);
    } catch {
      return null;
    }
    if (segment === '' || segment === '.' || segment === '..' || /[\\/\0]/.test(segment) || /^[A-Za-z]:/.test(segment)) return null;
    segments.push(segment);
  }
  return segments;
}

/** `sthyra-media://guard/renders/a.png` → `renders/a.png` (each segment encoded again), or null. */
export function mediaPath(url: string): string | null {
  const segments = safeSegments(url, MEDIA_SCHEME, MEDIA_HOST);
  if (!segments || !segments.length) return null;
  return segments.map(encodeURIComponent).join('/');
}

/** `sthyra-app://bundle/assets/x.js` → `<rendererDir>/assets/x.js`; the bare origin is index.html. Null outside the folder. */
export function bundleFile(rendererDir: string, url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const pathname = parsed.pathname === '' || parsed.pathname === '/' ? '/index.html' : parsed.pathname;
  const segments = safeSegments(`${parsed.protocol}//${parsed.host}${pathname}`, APP_SCHEME, APP_HOST);
  if (!segments || !segments.length) return null;
  const file = join(rendererDir, ...segments);
  const rel = relative(rendererDir, file);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return null;
  return file;
}

function plain(status: number): Response {
  return new Response(null, { status, headers: { 'cache-control': 'no-store' } });
}

export async function serveBundle(request: Request, rendererDir: string): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return plain(405);
  const file = bundleFile(rendererDir, request.url);
  if (!file) return plain(404);
  let body: Buffer;
  try {
    // A link inside the folder must not lead out of it.
    const [root, real] = await Promise.all([realpath(rendererDir), realpath(file)]);
    if (real !== root && !real.startsWith(root + sep)) return plain(404);
    body = await readFile(real);
  } catch {
    return plain(404);
  }
  const headers = {
    'content-type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
    'content-security-policy': CSP,
    'x-content-type-options': 'nosniff',
    'cache-control': 'no-cache',
  };
  return new Response(request.method === 'HEAD' ? null : new Uint8Array(body), { status: 200, headers });
}

export async function proxyMedia(
  request: Request,
  endpoint: { baseUrl: string; secret: string } | null,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return plain(405);
  const path = mediaPath(request.url);
  if (!path) return plain(404);
  if (!endpoint) return plain(503);
  let upstream: Response;
  try {
    upstream = await fetchImpl(`${endpoint.baseUrl}/media/${path}`, {
      method: request.method,
      headers: { authorization: `Bearer ${endpoint.secret}` },
      redirect: 'error',
    });
  } catch {
    return plain(502);
  }
  const headers: Record<string, string> = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
  const type = upstream.headers.get('content-type');
  if (type) headers['content-type'] = type;
  const length = upstream.headers.get('content-length');
  if (length && upstream.ok) headers['content-length'] = length;
  return new Response(upstream.ok && request.method === 'GET' ? upstream.body : null, { status: upstream.status, headers });
}
