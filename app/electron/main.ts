// The Electron main process: one instance, one locked-down window, the Guard process, the preload API's handlers and
// the two schemes. Flags: --guard=sample|stand-in|carrier, --data-dir, --renderer-dir, --dev-url, --smoke (paths.ts).
// In carrier mode the bridge hands free text to the conversation loop when the studio key is stored (bridge.ts).

import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, session, type MenuItemConstructorOptions } from 'electron';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHANNELS, createBridge, readAppInternalMethods, senderIsWindow, type SenderEvent } from './bridge.js';
import { createConversationLoop } from './conversation/loop.js';
import type { QueryFn } from './conversation/types.js';
import { createGuardProcess, type GuardProcess } from './guardProcess.js';
import { devCsp, proxyMedia, SCHEME_PRIVILEGES, serveBundle } from './mediaProtocol.js';
import { APP_ORIGIN, APP_SCHEME, guardLaunch, MEDIA_SCHEME, parseShellOptions, type ShellOptions } from './paths.js';
import { createSmoke, type Smoke } from './smoke.js';

const HERE = dirname(fileURLToPath(import.meta.url));
/** Compiled by tsconfig.preload.json into its own folder (dist-electron/preload/electron/preload.cjs). */
const PRELOAD = join(HERE, '..', 'preload', 'electron', 'preload.cjs');

/** The SDK's `query`, loaded on the first conversation turn: sample, stand-in and smoke runs never load the SDK. */
const sdkQuery: QueryFn = (params) =>
  (async function* () {
    const { query } = await import('@anthropic-ai/claude-agent-sdk');
    yield* query(params);
  })();

function readOptions(): ShellOptions | null {
  try {
    return parseShellOptions(process.argv, { platform: process.platform, env: process.env, home: homedir(), cwd: process.cwd(), appRoot: app.getAppPath() });
  } catch (error) {
    process.stderr.write(`Sthyra OS: ${(error as Error).message}\n`);
    return null;
  }
}

function applicationMenu(devTools: boolean): Menu {
  const view: MenuItemConstructorOptions[] = [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }];
  if (devTools) view.push({ type: 'separator' }, { role: 'toggleDevTools' });
  const template: MenuItemConstructorOptions[] = [
    process.platform === 'darwin' ? { role: 'appMenu' } : { role: 'fileMenu' },
    { role: 'editMenu' },
    { label: 'View', submenu: view },
    { role: 'windowMenu' },
  ];
  return Menu.buildFromTemplate(template);
}

function main() {
  const options = readOptions();
  if (!options) {
    app.exit(2);
    return;
  }
  if (!options.devUrl && !existsSync(join(options.rendererDir, 'index.html'))) {
    process.stdout.write(`${options.smoke ? `SMOKE FAIL mode=${options.guard} ` : 'Sthyra OS: '}no built page in ${options.rendererDir}\n`);
    app.exit(1);
    return;
  }

  // Chromium's own files stay out of the Guard's data folder (C6), whatever name the packaged app is given. A smoke
  // run keeps them in a folder of its own, so it neither meets a running window's lock nor leaves anything behind.
  if (options.smoke) {
    const scratch = mkdtempSync(join(tmpdir(), 'sthyra-smoke-'));
    app.setPath('userData', scratch);
    process.on('exit', () => rmSync(scratch, { recursive: true, force: true }));
  } else {
    app.setPath('userData', join(app.getPath('appData'), 'sthyra-os'));
  }

  if (!app.requestSingleInstanceLock()) {
    app.exit(0);
    return;
  }

  app.enableSandbox();
  protocol.registerSchemesAsPrivileged(SCHEME_PRIVILEGES);

  const appRoot = app.getAppPath();
  const launch = guardLaunch({
    packaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    appRoot,
    platform: process.platform,
    env: process.env,
    home: homedir(),
  });
  const pageUrl = options.devUrl ?? `${APP_ORIGIN}/index.html`;
  const pagePrefix = options.devUrl ? new URL(options.devUrl).origin + '/' : `${APP_ORIGIN}/`;
  let win: BrowserWindow | null = null;
  let smoke: Smoke | null = null;

  const isTrustedSender = (event: SenderEvent) => !!win && !win.isDestroyed() && senderIsWindow(event, win.webContents, pagePrefix);
  const sendToWindow = (channel: string, payload: unknown) => {
    if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
  };

  const guard: GuardProcess | null =
    options.guard === 'sample'
      ? null
      : createGuardProcess({
          mode: options.guard,
          dataDir: options.dataDir,
          command: launch.command,
          env: launch.env,
          onState: (state) => bridge.reportState(state),
          onEndpoint: (endpoint) => bridge.connect(endpoint),
          log: (line) => process.stderr.write(`${line}\n`),
        });

  const bridge = createBridge({
    mode: options.guard,
    ipc: ipcMain,
    isTrustedSender,
    guard,
    appInternalMethods: readAppInternalMethods(launch.appInternalMethodsFile),
    send: sendToWindow,
    showOpenDialog: (dialogOptions) => (win && !win.isDestroyed() ? dialog.showOpenDialog(win, dialogOptions) : dialog.showOpenDialog(dialogOptions)),
    createConversationLoop:
      options.guard === 'carrier'
        ? (conversationGuard) => createConversationLoop({ guard: conversationGuard, query: sdkQuery, now: () => new Date(), dataDir: options.dataDir })
        : undefined,
  });

  let stopping: Promise<void> | null = null;
  const shutdown = () =>
    (stopping ??= (async () => {
      bridge.dispose();
      if (guard) await guard.stop();
    })());

  let readyToQuit = false;
  app.on('before-quit', (event) => {
    if (readyToQuit) return;
    event.preventDefault();
    void shutdown().finally(() => {
      readyToQuit = true;
      app.quit();
    });
  });
  app.on('window-all-closed', () => app.quit());
  process.on('SIGINT', () => app.quit());
  process.on('SIGTERM', () => app.quit());

  app.on('second-instance', () => {
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });

  // No other window, no webview, anywhere in the app.
  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-attach-webview', (event) => event.preventDefault());
  });

  if (options.smoke) {
    smoke = createSmoke({
      mode: options.guard,
      print: (line) => process.stdout.write(`${line}\n`),
      finish: (code) => void shutdown().finally(() => app.exit(code)),
      problem: () => guard?.problem ?? null,
    });
    ipcMain.on(CHANNELS.rendered, (event, report: unknown) => {
      if (isTrustedSender(event)) smoke?.rendered(report);
    });
  }

  void app.whenReady().then(() => {
    if (options.smoke) app.dock?.hide();

    protocol.handle(APP_SCHEME, (request) => serveBundle(request, options.rendererDir));
    protocol.handle(MEDIA_SCHEME, (request) => proxyMedia(request, guard?.endpoint ?? null));

    const ses = session.defaultSession;
    ses.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    ses.setPermissionCheckHandler(() => false);
    ses.setDevicePermissionHandler(() => false);
    if (options.devUrl) {
      const origin = new URL(options.devUrl).origin;
      ses.webRequest.onHeadersReceived({ urls: [`${origin}/*`] }, (details, callback) => {
        callback({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [devCsp(origin)] } });
      });
    }

    Menu.setApplicationMenu(applicationMenu(Boolean(options.devUrl)));
    guard?.start();

    win = new BrowserWindow({
      width: 1280,
      height: 820,
      minWidth: 1024,
      minHeight: 640,
      show: false,
      title: 'Sthyra OS',
      webPreferences: {
        preload: PRELOAD,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        nodeIntegrationInWorker: false,
        nodeIntegrationInSubFrames: false,
        webSecurity: true,
        allowRunningInsecureContent: false,
        webviewTag: false,
        navigateOnDragDrop: false,
        spellcheck: false,
        devTools: Boolean(options.devUrl),
        additionalArguments: [`--sthyra-mode=${options.guard}`],
      },
    });
    const contents = win.webContents;
    // The page moves only by its hash (HashRouter), which is not a navigation: every navigation and redirect is refused.
    contents.on('will-navigate', (event) => event.preventDefault());
    contents.on('will-frame-navigate', (event) => {
      if (!event.isMainFrame) event.preventDefault();
    });
    contents.on('will-redirect', (event) => event.preventDefault());

    if (smoke) {
      contents.on('render-process-gone', (_event, details) => smoke?.fail(`the window's process stopped (${details.reason})`));
      contents.on('did-fail-load', (_event, _code, description, _url, isMainFrame) => {
        if (isMainFrame) smoke?.fail(`the page did not load (${description})`);
      });
      contents.on('console-message', (event) => {
        if (/Content Security Policy/i.test(event.message)) smoke?.fail(`the CSP refused something: ${event.message.slice(0, 240)}`);
      });
    } else {
      win.once('ready-to-show', () => win?.show());
    }
    // The page hears the Guard's state as it is now, then every change.
    contents.on('did-finish-load', () => {
      if (guard) bridge.reportState(guard.state);
    });
    win.on('closed', () => {
      win = null;
    });

    void win.loadURL(pageUrl);
  });
}

main();
