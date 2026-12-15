#!/usr/bin/env node
'use strict';
/**
 * Captura quadros da animação (tools/animacao/animacao.html) usando Edge/Chrome headless via CDP.
 * Sem dependências externas (WebSocket nativo do Node 22+).
 *
 * Uso:
 *   node tools/animacao/capture.js <fluxo|stacks|ciclo> <fps> <pasta_saida> [--times=1.2,3.4] [--browser=caminho]
 */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const args = process.argv.slice(2);
const scene = args[0] || 'fluxo';
const fps = Number(args[1] || 12);
const outDir = path.resolve(args[2] || path.join(os.tmpdir(), 'anim_frames', scene));
const timesArg = args.find((a) => a.startsWith('--times='));
const browserArg = args.find((a) => a.startsWith('--browser='));

const BROWSERS = [
  browserArg ? browserArg.slice('--browser='.length) : null,
  process.env.BROWSER_PATH,
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
].filter(Boolean);
const browser = BROWSERS.find((p) => fs.existsSync(p));
if (!browser) { console.error('Navegador (Edge/Chrome) não encontrado. Use --browser=<caminho>.'); process.exit(1); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const W = 1280, H = 720;

(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  const debugPort = 9400 + Math.floor(Math.random() * 400);
  const userDir = path.join(os.tmpdir(), 'anim-edge-' + Date.now());
  const htmlPath = path.join(__dirname, 'animacao.html');
  const url = 'file:///' + htmlPath.replace(/\\/g, '/') + '?scene=' + encodeURIComponent(scene);
  const proc = spawn(browser, ['--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${userDir}`,
    '--no-first-run', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', `--window-size=${W},${H}`, 'about:blank'], { stdio: 'ignore' });
  try {
    let targets;
    for (let i = 0; i < 40; i++) {
      try { targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json(); if (targets.some((t) => t.type === 'page')) break; } catch (e) { /* aguarda */ }
      await sleep(250);
    }
    const target = targets.find((t) => t.type === 'page');
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let id = 0; const pending = new Map(); const errors = [];
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
      if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text + ' ' + (m.params.exceptionDetails.exception?.description || ''));
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('console.error: ' + m.params.args.map((a) => a.value || a.description || '').join(' '));
    };
    const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
    const evalJs = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); return r.result?.result?.value; };

    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url });
    let ready = false;
    for (let i = 0; i < 60; i++) { ready = await evalJs('window.PRONTO === true'); if (ready) break; await sleep(150); }
    if (!ready) throw new Error('animacao.html não ficou pronta: ' + JSON.stringify(errors));
    const duration = await evalJs('window.DURACAO');

    if (timesArg) {
      const times = timesArg.slice('--times='.length).split(',').map(Number);
      for (let k = 0; k < times.length; k++) {
        await evalJs(`window.setFrame(${times[k]})`);
        await sleep(80);
        const shot = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: W, height: H, scale: 1 } });
        const file = path.join(outDir, `preview_${scene}_${String(k).padStart(2, '0')}_t${times[k]}.png`);
        fs.writeFileSync(file, Buffer.from(shot.result.data, 'base64'));
      }
      console.log(`[${scene}] ${times.length} preview(s) em ${outDir}` + (errors.length ? ' | ERROS: ' + errors.join(' | ') : ''));
    } else {
      const total = Math.max(1, Math.round(duration * fps));
      for (let f = 0; f < total; f++) {
        const t = f / fps;
        await evalJs(`window.setFrame(${t})`);
        const shot = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: W, height: H, scale: 1 } });
        fs.writeFileSync(path.join(outDir, `f_${String(f).padStart(5, '0')}.png`), Buffer.from(shot.result.data, 'base64'));
        if (f % 25 === 0) process.stdout.write(`[${scene}] ${f}/${total}\r`);
      }
      console.log(`[${scene}] ${total} quadros (${duration.toFixed(1)}s @ ${fps}fps) em ${outDir}` + (errors.length ? ' | ERROS: ' + errors.join(' | ') : ''));
    }
    ws.close();
  } finally {
    try { proc.kill(); } catch (e) { /* ignore */ }
    await sleep(200);
    try { fs.rmSync(userDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
})().catch((e) => { console.error('FALHA:', e.message); process.exit(1); });
