// A tiny driver for headless Chrome or Edge over the DevTools protocol. No packages needed (Node 22+).
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const env = process.env;
const CANDIDATES = [
  env.CHROME_PATH,
  ...[env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean).flatMap(p => [
    join(p, 'Google/Chrome/Application/chrome.exe'), join(p, 'Microsoft/Edge/Application/msedge.exe')]),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge',
].filter(Boolean);
const wait = ms => new Promise(r => setTimeout(r, ms));

export async function launch() {
  const exe = CANDIDATES.find(p => existsSync(p));
  if (!exe) throw new Error('No Chrome or Edge found. Set CHROME_PATH to the browser program.');
  const profile = mkdtempSync(join(tmpdir(), 'impact-frames-'));
  const proc = spawn(exe, ['--headless=new', '--mute-audio', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0',
    `--user-data-dir=${profile}`, '--window-size=1440,900', 'about:blank'], { stdio: 'ignore', windowsHide: true });
  const portFile = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 200 && !existsSync(portFile); i++) await wait(50);
  await wait(100);
  const [port, path] = readFileSync(portFile, 'utf8').trim().split('\n');
  const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let id = 0; const waiting = new Map(), listeners = [];
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id) { const p = waiting.get(m.id); waiting.delete(m.id); m.error ? p.no(new Error(m.error.message)) : p.ok(m.result); } else listeners.forEach(f => f(m));
  };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => { waiting.set(++id, { ok, no }); ws.send(JSON.stringify({ id, method, params, sessionId })); });

  async function page({ width = 1440, height = 900, mobile = false, scale = 1, downloads, reduced = false } = {}) {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const cmd = (m, p) => send(m, p, sessionId), problems = [], requests = [];
    listeners.push(m => {
      if (m.sessionId !== sessionId) return;
      if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
      if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) problems.push(m.params.args.map(a => a.value ?? a.description).join(' '));
      if (m.method === 'Log.entryAdded' && ['error', 'warning'].includes(m.params.entry.level)) problems.push(m.params.entry.text);
      if (m.method === 'Network.requestWillBeSent') requests.push(m.params.request.url);
    });
    for (const d of ['Runtime', 'Log', 'Page', 'Network', 'DOM']) await cmd(d + '.enable');
    await cmd('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile });
    if (reduced) await cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    if (downloads) await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
    const evaluate = async (fn, ...args) => {
      const expression = typeof fn === 'string' ? fn : `(${fn})(...${JSON.stringify(args)})`;
      const r = await cmd('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    return {
      problems, requests, evaluate, cmd,
      open: async url => { const seen = new Promise(ok => listeners.push(m => m.sessionId === sessionId && m.method === 'Page.loadEventFired' && ok())); await cmd('Page.navigate', { url }); await seen; },
      until: async (fn, ms = 20000, ...args) => { const end = Date.now() + ms; while (Date.now() < end) { if (await evaluate(fn, ...args)) return true; await wait(80); } throw new Error('Timed out waiting for: ' + fn); },
      upload: async (selector, file) => {
        const { root } = await cmd('DOM.getDocument'), { nodeId } = await cmd('DOM.querySelector', { nodeId: root.nodeId, selector });
        await cmd('DOM.setFileInputFiles', { nodeId, files: [file] });
      },
      click: async (x, y) => { for (const type of ['mousePressed', 'mouseReleased']) await cmd('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); },
      drag: async (x0, y0, x1, y1) => {
        await cmd('Input.dispatchMouseEvent', { type: 'mousePressed', x: x0, y: y0, button: 'left', clickCount: 1 });
        for (let i = 1; i <= 6; i++) await cmd('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x0 + (x1 - x0) * i / 6, y: y0 + (y1 - y0) * i / 6, button: 'left', buttons: 1 });
        await cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x1, y: y1, button: 'left', clickCount: 1 });
      },
      key: async (key, code = key) => { for (const type of ['keyDown', 'keyUp']) await cmd('Input.dispatchKeyEvent', { type, key, code }); },
      shot: async (full = false) => Buffer.from((await cmd('Page.captureScreenshot', { format: 'png', captureBeyondViewport: full, ...(full ? { clip: { x: 0, y: 0, ...(({ width, height }) => ({ width, height }))((await cmd('Page.getLayoutMetrics')).cssContentSize), scale: 1 } } : {}) })).data, 'base64'),
      close: () => send('Target.closeTarget', { targetId }),
    };
  }
  return { page, close: async () => { try { await send('Browser.close'); } catch { proc.kill(); } await wait(600); try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* the system clears its temp folder */ } } };
}
