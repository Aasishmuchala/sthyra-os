// Runs in the default environment: src/test/setup.ts needs a window, so the node docblock cannot be used. The code
// under test uses Node's Request and Response only.

import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bundleFile, CSP, mediaPath, proxyMedia, serveBundle } from './mediaProtocol';

describe('sthyra-media://', () => {
  it('maps a picture to the Guard /media/ path and refuses anything that could leave it', () => {
    expect(mediaPath('sthyra-media://guard/renders/r01.png')).toBe('renders/r01.png');
    expect(mediaPath('sthyra-media://guard/grabs/view%201.png')).toBe('grabs/view%201.png');
    // Dot segments are resolved by the address itself and never climb above the Guard's /media/ root.
    expect(mediaPath('sthyra-media://guard/a/%2e%2e/%2e%2e/%2e%2e/r01.png')).toBe('r01.png');
    expect(mediaPath('sthyra-media://guard/a/..%2fsecrets')).toBeNull();
    expect(mediaPath('sthyra-media://guard/a%5c..%5csecrets')).toBeNull();
    expect(mediaPath('sthyra-media://guard/C:/secrets')).toBeNull();
    expect(mediaPath('sthyra-media://guard/')).toBeNull();
    expect(mediaPath('sthyra-media://elsewhere/renders/r01.png')).toBeNull();
    expect(mediaPath('sthyra-app://guard/renders/r01.png')).toBeNull();
  });

  it('adds the app secret on the way to the Guard and passes back only the picture and its type', async () => {
    const calls: { url: string; init: RequestInit | undefined }[] = [];
    const fakeFetch = (async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { 'content-type': 'image/png', 'content-length': '3', 'set-cookie': 'a=b', 'x-guard': 'inside' },
      });
    }) as unknown as typeof fetch;
    const response = await proxyMedia(new Request('sthyra-media://guard/renders/r01.png'), { baseUrl: 'http://127.0.0.1:5001', secret: 's3cret' }, fakeFetch);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('http://127.0.0.1:5001/media/renders/r01.png');
    expect(calls[0].init?.headers).toEqual({ authorization: 'Bearer s3cret' });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(response.headers.get('x-guard')).toBeNull();
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([1, 2, 3]);
  });

  it('answers 404 for a refused path, 503 with no Guard running, 502 when the Guard cannot be reached, 405 for writes', async () => {
    const endpoint = { baseUrl: 'http://127.0.0.1:5001', secret: 's' };
    const never = (async () => {
      throw new Error('should not be called');
    }) as unknown as typeof fetch;
    const failing = (async () => {
      throw new TypeError('connection refused');
    }) as unknown as typeof fetch;
    expect((await proxyMedia(new Request('sthyra-media://guard/a/..%2fb'), endpoint, never)).status).toBe(404);
    expect((await proxyMedia(new Request('sthyra-media://guard/r.png'), null, never)).status).toBe(503);
    expect((await proxyMedia(new Request('sthyra-media://guard/r.png'), endpoint, failing)).status).toBe(502);
    expect((await proxyMedia(new Request('sthyra-media://guard/r.png', { method: 'POST', body: 'x' }), endpoint, never)).status).toBe(405);
  });
});

describe('sthyra-app://', () => {
  let root: string;
  let dir: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'sthyra-bundle-'));
    dir = join(root, 'dist');
    mkdirSync(join(dir, 'assets'), { recursive: true });
    writeFileSync(join(dir, 'index.html'), '<!doctype html><div id="root"></div>');
    writeFileSync(join(dir, 'assets', 'index-1.js'), 'export {};');
    writeFileSync(join(dir, 'assets', 'font.woff2'), 'w');
    writeFileSync(join(root, 'outside.txt'), 'not for the page');
    symlinkSync(join(root, 'outside.txt'), join(dir, 'assets', 'link.txt'));
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('serves the built page with the CSP and the right types', async () => {
    const page = await serveBundle(new Request('sthyra-app://bundle/index.html'), dir);
    expect(page.status).toBe(200);
    expect(page.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(page.headers.get('content-security-policy')).toBe(CSP);
    expect(await page.text()).toContain('id="root"');
    const script = await serveBundle(new Request('sthyra-app://bundle/assets/index-1.js'), dir);
    expect(script.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    expect((await serveBundle(new Request('sthyra-app://bundle/assets/font.woff2'), dir)).headers.get('content-type')).toBe('font/woff2');
    expect((await serveBundle(new Request('sthyra-app://bundle/'), dir)).status).toBe(200);
  });

  it('never reads outside the folder', async () => {
    // Dot segments are resolved by the address itself and never climb above the folder.
    expect(bundleFile(dir, 'sthyra-app://bundle/%2e%2e/%2e%2e/outside.txt')).toBe(join(dir, 'outside.txt'));
    expect((await serveBundle(new Request('sthyra-app://bundle/%2e%2e/outside.txt'), dir)).status).toBe(404);
    expect(bundleFile(dir, 'sthyra-app://bundle/assets%2f..%2f..%2foutside.txt')).toBeNull();
    expect(bundleFile(dir, 'sthyra-app://elsewhere/index.html')).toBeNull();
    expect((await serveBundle(new Request('sthyra-app://bundle/assets/link.txt'), dir)).status).toBe(404);
    expect((await serveBundle(new Request('sthyra-app://bundle/missing.js'), dir)).status).toBe(404);
    expect((await serveBundle(new Request('sthyra-app://bundle/assets'), dir)).status).toBe(404);
  });

  it('the CSP allows only the bundle, the Guard pictures and no network', () => {
    expect(CSP).toContain("default-src 'none'");
    expect(CSP).toContain("script-src 'self'");
    expect(CSP).toContain("img-src 'self' sthyra-media: data: blob:");
    expect(CSP).toContain("font-src 'self' data:");
    expect(CSP).toContain("connect-src 'none'");
    expect(CSP).not.toContain('unsafe');
    expect(CSP).not.toMatch(/https?:/);
  });
});
