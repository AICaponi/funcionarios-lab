// Smoke test da SPA via Chrome DevTools Protocol (sem dependências externas)
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9333;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const userDir = path.join(os.tmpdir(), 'edge-smoke-' + Date.now());
  const proc = spawn(EDGE, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${userDir}`, '--no-first-run', '--disable-gpu', '--window-size=1440,1000', 'about:blank'], { stdio: 'ignore' });
  try {
    let targets;
    for (let i = 0; i < 30; i++) {
      try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); if (targets.some((t) => t.type === 'page')) break; } catch (e) { /* wait */ }
      await sleep(300);
    }
    const target = targets.find((t) => t.type === 'page');
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let id = 0; const pending = new Map(); const errors = [];
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
      if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.text + ' ' + (msg.params.exceptionDetails.exception?.description || ''));
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errors.push('console.error: ' + msg.params.args.map((a) => a.value || a.description || '').join(' '));
    };
    const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
    const evalJs = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); return r.result?.result?.value; };

    await send('Page.enable'); await send('Runtime.enable');
    await send('Page.navigate', { url: 'http://127.0.0.1:8080/' });
    await sleep(2500);
    console.log('1) Título:', await evalJs('document.title'));
    console.log('2) Login visível:', await evalJs("!document.querySelector('#login-view').classList.contains('d-none')"));

    // login real pela UI
    await evalJs("document.querySelector('#login-btn').click()");
    await sleep(2500);
    console.log('3) App visível após login:', await evalJs("!document.querySelector('#app-view').classList.contains('d-none')"));
    console.log('4) Página inicial:', await evalJs("document.querySelector('#page-title').textContent + ' | KPIs=' + document.querySelectorAll('.kpi-card').length + ' | canvases=' + document.querySelectorAll('canvas').length + ' | charts=' + Object.keys(state.charts).length"));

    // navega para funcionários
    await evalJs("location.hash = '#/funcionarios'");
    await sleep(2000);
    console.log('5) Funcionários:', await evalJs("document.querySelector('#page-title').textContent + ' | linhas=' + document.querySelectorAll('#tabela-card tbody tr').length + ' | pag=' + (document.querySelector('.card-footer')?.innerText || '').replace(/\\s+/g,' ').slice(0,80)"));

    // busca por um nome que existe
    const primeiroNome = await evalJs("document.querySelector('#tabela-card .func-nome').textContent.trim().split(' ')[0]");
    await evalJs(`(() => { const i = document.querySelector('#filtro-busca'); i.value = ${JSON.stringify(primeiroNome)}; i.dispatchEvent(new Event('input', {bubbles:true})); })()`);
    await sleep(1500);
    console.log('6) Busca ' + primeiroNome + ':', await evalJs("'linhas=' + document.querySelectorAll('#tabela-card tbody tr').length + ' | ' + (document.querySelector('.card-footer')?.innerText || '').replace(/\\s+/g,' ').slice(0,60)"));
    await evalJs("document.querySelector('[data-action=limpar-filtros]').click()");
    await sleep(1500);

    // seleciona 2 checkboxes
    await evalJs("(() => { const cs = [...document.querySelectorAll('#tabela-card .row-check')].slice(0,2); cs.forEach(c => { c.checked = true; c.dispatchEvent(new Event('change', {bubbles:true})); }); })()");
    await sleep(400);
    console.log('7) Seleção:', await evalJs("document.querySelector('#sel-bar').innerText.replace(/\\s+/g,' ').trim()"));

    // abre detalhe do primeiro
    await evalJs("document.querySelector('#tabela-card [data-action=ver]').click()");
    await sleep(2000);
    console.log('8) Detalhe:', await evalJs("(() => { const b = document.querySelector('#detalhe-body'); return 'modal=' + document.querySelector('#modal-detalhe').classList.contains('show') + ' | texto=' + b.innerText.replace(/\\s+/g,' ').slice(0,140); })()"));
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    if (shot.result?.data) fs.writeFileSync(path.join(os.tmpdir(), 'spa-detalhe.png'), Buffer.from(shot.result.data, 'base64'));

    // fecha modal e vai para dashboard, screenshot
    const shotDet = await send('Page.captureScreenshot', { format: 'png' });
    if (shotDet.result?.data) fs.writeFileSync(path.join(os.tmpdir(), 'spa-detalhe.png'), Buffer.from(shotDet.result.data, 'base64'));
    await evalJs("bootstrap.Modal.getInstance(document.querySelector('#modal-detalhe')).hide()");
    await evalJs("location.hash = '#/dashboard'");
    await sleep(2000);
    const shot2 = await send('Page.captureScreenshot', { format: 'png' });
    if (shot2.result?.data) fs.writeFileSync(path.join(os.tmpdir(), 'spa-dashboard.png'), Buffer.from(shot2.result.data, 'base64'));
    console.log('9) Erros JS capturados:', errors.length ? errors.slice(0, 8) : 'nenhum');
    ws.close();
  } finally {
    try { proc.kill(); } catch (e) { /* ignore */ }
    try { fs.rmSync(userDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
})().catch((e) => { console.error('SMOKE FAIL', e); process.exit(1); });
