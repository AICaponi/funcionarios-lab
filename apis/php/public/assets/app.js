'use strict';

/* =====================================================================
 * funcionarios-lab | SPA (JS puro + Bootstrap 5 + Chart.js)
 * Conversa com QUALQUER backend que implemente o contrato /api/v1
 * (seletor de backend no rodapé da sidebar).
 * ===================================================================== */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const STATUS = {
  ATIVO: { label: 'Ativo', cls: 'text-bg-success' },
  FERIAS: { label: 'Férias', cls: 'text-bg-info' },
  AFASTADO: { label: 'Afastado', cls: 'text-bg-warning' },
  DESLIGADO: { label: 'Desligado', cls: 'text-bg-secondary' },
};
const PARENTESCOS = {
  FILHO: 'Filho', FILHA: 'Filha', CONJUGE: 'Cônjuge', COMPANHEIRO: 'Companheiro(a)',
  ENTEADO: 'Enteado', ENTEADA: 'Enteada', PAI: 'Pai', MAE: 'Mãe', OUTRO: 'Outro',
};
const CHART_COLORS = ['#6366f1', '#0ea5e9', '#22c55e', '#f59e0b', '#ef4444', '#a855f7', '#14b8a6', '#f97316', '#64748b', '#ec4899'];
const STATUS_COLORS = { ATIVO: '#22c55e', FERIAS: '#0ea5e9', AFASTADO: '#f59e0b', DESLIGADO: '#94a3b8' };

const state = {
  token: localStorage.getItem('lab_token') || null,
  usuario: JSON.parse(localStorage.getItem('lab_usuario') || 'null'),
  apiBase: localStorage.getItem('lab_api') || (location.origin + '/api/v1'),
  backendStack: null,
  page: 'dashboard',
  charts: {},
  deps: { departamentos: [], cargos: [] },
  list: { busca: '', departamento_id: '', cargo_id: '', status: '', ordenar: 'nome', ordem: 'asc', pagina: 1, por_pagina: 8 },
  selecionados: new Set(),
  detailId: null,
  detailFunc: null,
  confirmCb: null,
  modals: {},
  buscaTimer: null,
  booted: false,
};

/* ------------------------------ helpers ------------------------------ */
function escapeHtml(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const onlyDigits = (v) => String(v ?? '').replace(/\D+/g, '');
const fmtBRL = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fmtDate = (v) => {
  if (!v) return '—';
  const [y, m, d] = String(v).slice(0, 10).split('-');
  return d ? `${d}/${m}/${y}` : String(v);
};
const fmtDateTime = (v) => {
  if (!v) return '—';
  const s = String(v).replace(' ', 'T');
  const dt = new Date(s);
  return isNaN(dt) ? String(v) : dt.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
};
const cpfMask = (v) => {
  const d = onlyDigits(v).slice(0, 11);
  return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
};
const cepMask = (v) => onlyDigits(v).slice(0, 8).replace(/(\d{5})(\d)/, '$1-$2');
const hojeISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const iniciais = (nome) => String(nome || '?').trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
const statusBadge = (s) => `<span class="badge badge-soft ${(STATUS[s] || {}).cls || 'text-bg-secondary'}">${escapeHtml((STATUS[s] || {}).label || s)}</span>`;

function cpfValido(cpf) {
  const c = onlyDigits(cpf);
  if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
  let soma = 0;
  for (let i = 0; i < 9; i++) soma += Number(c[i]) * (10 - i);
  let dv1 = (soma * 10) % 11; if (dv1 === 10) dv1 = 0;
  if (Number(c[9]) !== dv1) return false;
  soma = 0;
  for (let i = 0; i < 10; i++) soma += Number(c[i]) * (11 - i);
  let dv2 = (soma * 10) % 11; if (dv2 === 10) dv2 = 0;
  return Number(c[10]) === dv2;
}

function toast(msg, type = 'success') {
  const el = document.createElement('div');
  el.className = `toast align-items-center text-bg-${type} border-0`;
  el.setAttribute('role', 'alert');
  el.innerHTML = `<div class="d-flex"><div class="toast-body">${escapeHtml(msg)}</div>
    <button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast"></button></div>`;
  $('#toast-container').appendChild(el);
  const t = new bootstrap.Toast(el, { delay: type === 'danger' ? 7000 : 3800 });
  el.addEventListener('hidden.bs.toast', () => el.remove());
  t.show();
}

function msgErro(e) {
  if (!e) return 'Erro inesperado.';
  const d = e.data;
  if (d && typeof d === 'object') {
    let msg = d.erro || 'Erro inesperado.';
    if (d.detalhes) msg += ' ' + Object.values(d.detalhes).join(' ');
    return msg;
  }
  if (typeof d === 'string' && d) return d;
  return e.message || 'Erro inesperado.';
}

async function api(path, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (state.token) headers['Authorization'] = 'Bearer ' + state.token;
  let res;
  try {
    res = await fetch(state.apiBase + path, {
      method: opts.method || 'GET', headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch (err) {
    throw { status: 0, data: { erro: `Falha de rede: o backend ${state.apiBase} está no ar?` } };
  }
  const ct = res.headers.get('content-type') || '';
  let data;
  if (ct.includes('json')) data = await res.json().catch(() => ({}));
  else data = await res.text();
  if (!res.ok) {
    if (res.status === 401 && path !== '/auth/login') logout(true);
    throw { status: res.status, data };
  }
  return data;
}

/* ------------------------------ auth / shell ------------------------------ */
function showLogin() {
  $('#app-view').classList.add('d-none');
  $('#login-view').classList.remove('d-none');
}
function logout(silent = false) {
  state.token = null; state.usuario = null;
  localStorage.removeItem('lab_token'); localStorage.removeItem('lab_usuario');
  showLogin();
  if (!silent) toast('Sessão encerrada.', 'info');
}
function enterApp() {
  $('#login-view').classList.add('d-none');
  $('#app-view').classList.remove('d-none');
  $('#user-nome').textContent = state.usuario.nome;
  $('#user-papel').textContent = `${state.usuario.papel} · ${state.usuario.email}`;
  $('#user-avatar').textContent = iniciais(state.usuario.nome);
  setBackendSelect();
  refreshHealth();
  if (!location.hash) history.replaceState(null, '', '#/dashboard');
  onHash();
}
async function doLogin(ev) {
  ev.preventDefault();
  const email = $('#login-email').value.trim();
  const senha = $('#login-senha').value;
  const erroBox = $('#login-erro'); erroBox.classList.add('d-none');
  const btn = $('#login-btn'); btn.disabled = true;
  btn.innerHTML = '<span class="spin"></span> Entrando…';
  try {
    const r = await api('/auth/login', { method: 'POST', body: { email, senha } });
    state.token = r.token; state.usuario = r.usuario;
    localStorage.setItem('lab_token', r.token);
    localStorage.setItem('lab_usuario', JSON.stringify(r.usuario));
    enterApp();
  } catch (e) {
    erroBox.textContent = msgErro(e);
    erroBox.classList.remove('d-none');
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<i class="bi bi-box-arrow-in-right me-1"></i> Entrar';
  }
}

async function refreshHealth() {
  const pill = $('#health-pill');
  pill.className = 'badge text-bg-secondary';
  pill.textContent = 'verificando…';
  try {
    const r = await fetch(state.apiBase + '/health');
    const d = await r.json();
    state.backendStack = d.stack || 'ok';
    pill.className = 'badge text-bg-success';
    pill.textContent = `● ${d.stack || 'online'} · online`;
  } catch (e) {
    state.backendStack = null;
    pill.className = 'badge text-bg-danger';
    pill.textContent = 'offline';
  }
}
const baseFromSelect = (v) => (v === 'same' ? location.origin + '/api/v1' : v);
function setBackendSelect() {
  const sel = $('#backend-select'), custom = $('#backend-custom');
  const opt = Array.from(sel.options).find((o) => o.value !== 'custom' && baseFromSelect(o.value) === state.apiBase);
  if (opt) { sel.value = opt.value; custom.classList.add('d-none'); }
  else { sel.value = 'custom'; custom.classList.remove('d-none'); custom.value = state.apiBase; }
}
async function applyBackend(base) {
  const clean = String(base || '').trim().replace(/\/+$/, '');
  if (!clean) return;
  state.apiBase = clean;
  localStorage.setItem('lab_api', clean);
  setBackendSelect();
  await refreshHealth();
  toast('Backend alterado para ' + clean, 'info');
  await onHash(true);
}

function applyTheme(t) {
  document.documentElement.setAttribute('data-bs-theme', t);
  localStorage.setItem('lab_theme', t);
  const i = $('#theme-toggle i');
  if (i) i.className = t === 'dark' ? 'bi bi-sun' : 'bi bi-moon-stars';
}

function setTopbar(titulo, sub, actions = '') {
  $('#page-title').textContent = titulo;
  $('#page-sub').textContent = sub || '';
  $('#topbar-actions').innerHTML = actions;
}

function destroyCharts() {
  Object.values(state.charts).forEach((c) => { try { c.destroy(); } catch (e) { /* ignore */ } });
  state.charts = {};
}

/* ------------------------------ router ------------------------------ */
async function onHash() {
  if (!state.token) return;
  const hash = location.hash.replace(/^#\/?/, '') || 'dashboard';
  const page = ['dashboard', 'funcionarios', 'lixeira', 'auditoria'].includes(hash) ? hash : 'dashboard';
  state.page = page;
  $$('#side-nav .nav-link').forEach((a) => a.classList.toggle('active', a.dataset.page === page));
  destroyCharts();
  try {
    if (page === 'dashboard') await renderDashboard();
    else if (page === 'funcionarios') await renderFuncionarios();
    else if (page === 'lixeira') await renderLixeira();
    else if (page === 'auditoria') await renderAuditoria();
  } catch (e) {
    if (e && e.status === 401) return;
    $('#page').innerHTML = `<div class="alert alert-danger"><i class="bi bi-exclamation-triangle me-1"></i>${escapeHtml(msgErro(e))}</div>`;
  }
}

/* ------------------------------ dashboard ------------------------------ */
async function renderDashboard() {
  setTopbar('Dashboard', 'Visão geral da força de trabalho · dados fictícios (LGPD)', `
    <button class="btn btn-sm btn-outline-secondary" data-top="atualizar"><i class="bi bi-arrow-clockwise"></i> Atualizar</button>`);
  $('#page').innerHTML = '<div class="text-center py-5 text-secondary"><span class="spin"></span> Carregando indicadores…</div>';
  const d = await api('/dashboard');
  const kpi = (icon, label, value, sub = '') => `
    <div class="col-sm-6 col-lg-4 col-xxl-2">
      <div class="card kpi-card d-flex flex-row align-items-center gap-3">
        <div class="kpi-icon"><i class="bi ${icon}"></i></div>
        <div class="min-w-0">
          <div class="kpi-label">${label}</div>
          <div class="kpi-value">${value}</div>
          ${sub ? `<div class="kpi-label mt-1">${sub}</div>` : ''}
        </div>
      </div>
    </div>`;

  $('#page').innerHTML = `
    <div class="row g-3">
      ${kpi('bi-people-fill', 'Funcionários', d.total_funcionarios, `${d.ativos} ativos · ${d.ferias} férias · ${d.afastados} afastados · ${d.desligados} desligados`)}
      ${kpi('bi-person-hearts', 'Dependentes', d.total_dependentes, 'vinculados a funcionários')}
      ${kpi('bi-cake2-fill', 'Idade média', `${Number(d.idade_media).toLocaleString('pt-BR')} anos`, 'funcionários ativos na base')}
      ${kpi('bi-cash-coin', 'Salário médio', fmtBRL(d.salario_medio), 'média mensal')}
      ${kpi('bi-gift-fill', 'Aniversariantes', d.aniversariantes_mes.length, 'do mês corrente')}
      ${kpi('bi-trash3-fill', 'Na lixeira', d.excluidos, 'soft delete restaurável')}
    </div>

    <div class="row g-3 mt-1">
      <div class="col-lg-7"><div class="card p-3 h-100">
        <div class="fw-semibold mb-2">Headcount por departamento</div>
        <div class="chart-box"><canvas id="chart-depto"></canvas></div>
      </div></div>
      <div class="col-lg-5"><div class="card p-3 h-100">
        <div class="fw-semibold mb-2">Distribuição por status</div>
        <div class="chart-box"><canvas id="chart-status"></canvas></div>
      </div></div>
      <div class="col-lg-8"><div class="card p-3 h-100">
        <div class="fw-semibold mb-2">Admissões por mês</div>
        <div class="chart-box"><canvas id="chart-admissoes"></canvas></div>
      </div></div>
      <div class="col-lg-4"><div class="card p-3 h-100">
        <div class="fw-semibold mb-2">Faixa etária</div>
        <div class="chart-box"><canvas id="chart-faixa"></canvas></div>
      </div></div>
    </div>

    <div class="row g-3 mt-1">
      <div class="col-lg-6"><div class="card p-3 h-100">
        <div class="fw-semibold mb-2"><i class="bi bi-gift me-1 text-primary"></i>Aniversariantes do mês</div>
        ${d.aniversariantes_mes.length ? `<div class="table-wrap"><table class="table table-sm table-hover mb-0">
          <thead><tr><th>Dia</th><th>Nome</th><th>Departamento</th></tr></thead>
          <tbody>${d.aniversariantes_mes.map((a) => `<tr><td class="fw-semibold">${String(a.dia).padStart(2, '0')}</td><td>${escapeHtml(a.nome)}</td><td>${escapeHtml(a.departamento_nome || '—')}</td></tr>`).join('')}</tbody>
        </table></div>` : '<div class="empty-state py-4"><i class="bi bi-calendar-x d-block mb-2"></i>Nenhum aniversariante neste mês.</div>'}
      </div></div>
      <div class="col-lg-6"><div class="card p-3 h-100">
        <div class="fw-semibold mb-2"><i class="bi bi-bar-chart me-1 text-primary"></i>Headcount por cargo</div>
        <div class="table-wrap"><table class="table table-sm mb-0">
          <thead><tr><th>Cargo</th><th class="text-end">Qtd.</th></tr></thead>
          <tbody>${d.por_cargo.slice(0, 8).map((c) => `<tr><td>${escapeHtml(c.cargo)}</td><td class="text-end fw-semibold">${c.quantidade}</td></tr>`).join('')}</tbody>
        </table></div>
      </div></div>
    </div>`;

  const mk = (id, cfg) => { const el = document.getElementById(id); if (el) state.charts[id] = new Chart(el, cfg); };
  Chart.defaults.font.family = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  Chart.defaults.color = getComputedStyle(document.body).color;

  const deptos = d.por_departamento;
  mk('chart-depto', {
    type: 'bar',
    data: {
      labels: deptos.map((x) => x.departamento),
      datasets: [{ label: 'Funcionários', data: deptos.map((x) => x.quantidade), backgroundColor: 'rgba(99,102,241,.78)', borderRadius: 8, maxBarThickness: 46 }],
    },
    options: { maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } },
  });

  mk('chart-status', {
    type: 'doughnut',
    data: {
      labels: d.por_status.map((x) => (STATUS[x.status] || {}).label || x.status),
      datasets: [{ data: d.por_status.map((x) => x.quantidade), backgroundColor: d.por_status.map((x) => STATUS_COLORS[x.status] || '#94a3b8'), borderWidth: 0 }],
    },
    options: { maintainAspectRatio: false, cutout: '62%', plugins: { legend: { position: 'bottom' } } },
  });

  mk('chart-admissoes', {
    type: 'line',
    data: {
      labels: d.admissoes_por_mes.map((x) => { const [y, m] = x.mes.split('-'); return `${m}/${y.slice(2)}`; }),
      datasets: [{ label: 'Admissões', data: d.admissoes_por_mes.map((x) => x.quantidade), borderColor: '#0ea5e9', backgroundColor: 'rgba(14,165,233,.16)', fill: true, tension: .35, pointRadius: 4 }],
    },
    options: { maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } },
  });

  mk('chart-faixa', {
    type: 'bar',
    data: {
      labels: d.por_faixa_etaria.map((x) => x.faixa),
      datasets: [{ label: 'Funcionários', data: d.por_faixa_etaria.map((x) => x.quantidade), backgroundColor: 'rgba(34,197,94,.75)', borderRadius: 8, maxBarThickness: 34 }],
    },
    options: { indexAxis: 'y', maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { beginAtZero: true, ticks: { precision: 0 } } } },
  });
}

/* ------------------------------ dependências (selects) ------------------------------ */
async function ensureDeps(force = false) {
  if (!force && state.deps.departamentos.length) return;
  const [d, c] = await Promise.all([api('/departamentos'), api('/cargos')]);
  state.deps = { departamentos: d.dados, cargos: c.dados };
}

/* ------------------------------ funcionários: lista ------------------------------ */
async function renderFuncionarios() {
  setTopbar('Funcionários', 'Busca, filtros, ordenação, seleção em lote, CRUD completo e dependentes', `
    <button class="btn btn-sm btn-outline-secondary" data-top="exportar" title="Extra da stack de referência PHP"><i class="bi bi-download"></i> Exportar CSV</button>
    <button class="btn btn-sm btn-outline-secondary" data-top="importar" title="Extra da stack de referência PHP"><i class="bi bi-upload"></i> Importar CSV</button>
    <button class="btn btn-sm btn-outline-secondary" data-top="modelo" title="Baixar arquivo modelo"><i class="bi bi-filetype-csv"></i> Modelo</button>
    <input type="file" id="import-file" accept=".csv,text/csv" class="d-none">
    <button class="btn btn-sm btn-primary" data-top="incluir"><i class="bi bi-plus-lg"></i> Incluir funcionário</button>`);
  await ensureDeps();
  const L = state.list;
  const deptoOpts = state.deps.departamentos.map((x) => `<option value="${x.id}">${escapeHtml(x.nome)} (${x.sigla})</option>`).join('');
  const cargoOpts = state.deps.cargos.filter((c) => !L.departamento_id || String(c.departamento_id) === String(L.departamento_id))
    .map((c) => `<option value="${c.id}">${escapeHtml(c.titulo)}</option>`).join('');

  $('#page').innerHTML = `
    <div class="card p-3 mb-3 toolbar">
      <div class="row g-2 align-items-end">
        <div class="col-12 col-lg-4">
          <label class="form-label small text-secondary mb-1" for="filtro-busca">Busca (nome, CPF, e-mail, matrícula)</label>
          <div class="input-group"><span class="input-group-text"><i class="bi bi-search"></i></span>
            <input id="filtro-busca" class="form-control" value="${escapeHtml(L.busca)}" placeholder="Ex.: Silva, 123.456.789-00, F00012"></div>
        </div>
        <div class="col-6 col-md-3 col-lg-2">
          <label class="form-label small text-secondary mb-1" for="filtro-depto">Departamento</label>
          <select id="filtro-depto" class="form-select"><option value="">Todos</option>${deptoOpts}</select>
        </div>
        <div class="col-6 col-md-3 col-lg-2">
          <label class="form-label small text-secondary mb-1" for="filtro-cargo">Cargo</label>
          <select id="filtro-cargo" class="form-select"><option value="">Todos</option>${cargoOpts}</select>
        </div>
        <div class="col-6 col-md-3 col-lg-2">
          <label class="form-label small text-secondary mb-1" for="filtro-status">Status</label>
          <select id="filtro-status" class="form-select"><option value="">Todos</option>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select>
        </div>
        <div class="col-6 col-md-3 col-lg-2">
          <button class="btn btn-outline-secondary w-100" data-action="limpar-filtros" title="Limpar filtros"><i class="bi bi-x-circle me-1"></i>Limpar</button>
        </div>
      </div>
    </div>
    <div id="sel-bar" class="alert alert-primary py-2 d-none align-items-center justify-content-between flex-wrap gap-2"></div>
    <div class="card" id="tabela-card"><div class="p-4 text-center text-secondary"><span class="spin"></span> Carregando…</div></div>`;

  $('#filtro-depto').value = L.departamento_id || '';
  $('#filtro-cargo').value = L.cargo_id || '';
  $('#filtro-status').value = L.status || '';
  updateSelectionBar();
  await loadList();
}

async function loadList() {
  const L = state.list;
  const q = new URLSearchParams({ pagina: String(L.pagina), por_pagina: String(L.por_pagina), ordenar: L.ordenar, ordem: L.ordem });
  if (L.busca) q.set('busca', L.busca);
  if (L.departamento_id) q.set('departamento_id', L.departamento_id);
  if (L.cargo_id) q.set('cargo_id', L.cargo_id);
  if (L.status) q.set('status', L.status);
  if (state.page !== 'funcionarios') return;
  try {
    const res = await api('/funcionarios?' + q.toString());
    if (state.page !== 'funcionarios') return;
    renderTabelaFuncionarios(res.dados, res.paginacao);
  } catch (e) {
    if (e && e.status === 401) return;
    const card = $('#tabela-card');
    if (card) card.innerHTML = `<div class="alert alert-danger m-3 mb-0"><i class="bi bi-exclamation-triangle me-1"></i>${escapeHtml(msgErro(e))}</div>`;
  }
}

function sortIcon(col) {
  const L = state.list;
  if (L.ordenar !== col) return '<i class="bi bi-arrow-down-up opacity-25 ms-1"></i>';
  return L.ordem === 'asc' ? '<i class="bi bi-sort-alpha-down ms-1"></i>' : '<i class="bi bi-sort-alpha-up-alt ms-1"></i>';
}

function renderTabelaFuncionarios(rows, pag) {
  const L = state.list;
  const card = $('#tabela-card');
  if (!card) return;
  const th = (col, label) => `<th><a class="sort-link" data-action="ordenar" data-col="${col}">${label}${sortIcon(col)}</a></th>`;
  const inicio = pag.total ? (pag.pagina - 1) * pag.por_pagina + 1 : 0;
  const fim = Math.min(pag.total, pag.pagina * pag.por_pagina);

  let pagBtns = '';
  const totalP = pag.total_paginas;
  const cur = pag.pagina;
  let start = Math.max(1, cur - 2), end = Math.min(totalP, cur + 2);
  if (start > 1) pagBtns += `<li class="page-item"><a class="page-link" data-action="pagina" data-pag="1">1</a></li>` + (start > 2 ? '<li class="page-item disabled"><span class="page-link">…</span></li>' : '');
  for (let p = start; p <= end; p++) pagBtns += `<li class="page-item ${p === cur ? 'active' : ''}"><a class="page-link" data-action="pagina" data-pag="${p}">${p}</a></li>`;
  if (end < totalP) pagBtns += (end < totalP - 1 ? '<li class="page-item disabled"><span class="page-link">…</span></li>' : '') + `<li class="page-item"><a class="page-link" data-action="pagina" data-pag="${totalP}">${totalP}</a></li>`;

  card.innerHTML = `
    <div class="table-wrap">
      <table class="table table-hover align-middle mb-0">
        <thead><tr>
          <th style="width:36px"><input type="checkbox" class="form-check-input" id="chk-todos" title="Selecionar todos da página"></th>
          ${th('nome', 'Nome')}${th('data_nascimento', 'Nascimento')}${th('salario', 'Salário')}${th('data_admissao', 'Admissão')}${th('status', 'Status')}
          <th class="text-end">Ações</th>
        </tr></thead>
        <tbody>
          ${rows.length ? rows.map((f) => `
            <tr class="${state.selecionados.has(f.id) ? 'row-selected' : ''}" data-row="${f.id}">
              <td><input type="checkbox" class="form-check-input row-check" data-id="${f.id}" ${state.selecionados.has(f.id) ? 'checked' : ''}></td>
              <td>
                <div class="d-flex align-items-center gap-2">
                  <div class="avatar">${escapeHtml(iniciais(f.nome))}</div>
                  <div>
                    <div class="func-nome">${escapeHtml(f.nome)}</div>
                    <div class="func-sub"><span class="mono">${escapeHtml(f.matricula)}</span> · ${escapeHtml(f.cargo_titulo)} · ${escapeHtml(f.departamento_sigla)}</div>
                    <div class="func-sub">${escapeHtml(f.email)}</div>
                  </div>
                </div>
              </td>
              <td class="text-nowrap">${fmtDate(f.data_nascimento)}<div class="func-sub">${f.idade} anos</div></td>
              <td class="text-nowrap fw-semibold">${fmtBRL(f.salario)}</td>
              <td class="text-nowrap">${fmtDate(f.data_admissao)}</td>
              <td class="text-nowrap">${statusBadge(f.status)}${f.total_dependentes ? `<div class="func-sub mt-1"><i class="bi bi-person-hearts"></i> ${f.total_dependentes} dep.</div>` : ''}</td>
              <td class="text-end text-nowrap">
                <button class="btn btn-sm btn-outline-primary" data-action="ver" data-id="${f.id}" title="Ver detalhes e dependentes"><i class="bi bi-eye"></i></button>
                <button class="btn btn-sm btn-outline-secondary" data-action="editar" data-id="${f.id}" title="Editar"><i class="bi bi-pencil"></i></button>
                <button class="btn btn-sm btn-outline-danger" data-action="excluir" data-id="${f.id}" data-nome="${escapeHtml(f.nome)}" title="Excluir (soft delete)"><i class="bi bi-trash3"></i></button>
              </td>
            </tr>`).join('') : `<tr><td colspan="7"><div class="empty-state"><i class="bi bi-search d-block mb-2"></i>Nenhum funcionário encontrado com os filtros atuais.</div></td></tr>`}
        </tbody>
      </table>
    </div>
    <div class="card-footer d-flex justify-content-between align-items-center flex-wrap gap-2 bg-transparent">
      <div class="small text-secondary">Mostrando <strong>${inicio}–${fim}</strong> de <strong>${pag.total}</strong> funcionário(s)</div>
      ${totalP > 1 ? `<nav><ul class="pagination pagination-sm mb-0">
        <li class="page-item ${cur <= 1 ? 'disabled' : ''}"><a class="page-link" data-action="pagina" data-pag="${cur - 1}"><i class="bi bi-chevron-left"></i></a></li>
        ${pagBtns}
        <li class="page-item ${cur >= totalP ? 'disabled' : ''}"><a class="page-link" data-action="pagina" data-pag="${cur + 1}"><i class="bi bi-chevron-right"></i></a></li>
      </ul></nav>` : ''}
    </div>`;

  const chk = $('#chk-todos');
  if (chk) {
    const todos = rows.filter((r) => state.selecionados.has(r.id)).length;
    chk.checked = rows.length > 0 && todos === rows.length;
    chk.indeterminate = todos > 0 && todos < rows.length;
  }
  updateSelectionBar();
}

function updateSelectionBar() {
  const bar = $('#sel-bar');
  if (!bar) return;
  const n = state.selecionados.size;
  if (!n) { bar.classList.add('d-none'); bar.classList.remove('d-flex'); bar.innerHTML = ''; return; }
  bar.classList.remove('d-none'); bar.classList.add('d-flex');
  const podeExcluir = state.usuario && ['ADMIN', 'RH'].includes(state.usuario.papel);
  bar.innerHTML = `<div><i class="bi bi-check2-square me-1"></i><strong>${n}</strong> funcionário(s) selecionado(s)</div>
    <div class="d-flex gap-2">
      <button class="btn btn-sm btn-outline-secondary" data-action="limpar-selecao">Limpar seleção</button>
      ${podeExcluir ? '<button class="btn btn-sm btn-danger" data-action="excluir-selecionados"><i class="bi bi-trash3 me-1"></i>Excluir selecionados</button>' : ''}
    </div>`;
  $$('#tabela-card tbody tr[data-row]').forEach((tr) => tr.classList.toggle('row-selected', state.selecionados.has(Number(tr.dataset.row))));
}

async function excluirSelecionados() {
  const ids = Array.from(state.selecionados);
  if (!ids.length) return;
  confirmar('Excluir selecionados', `Enviar <strong>${ids.length}</strong> funcionário(s) para a lixeira? Quem possuir dependentes não será excluído.`, async () => {
    let ok = 0; const erros = [];
    for (const id of ids) {
      try { await api(`/funcionarios/${id}`, { method: 'DELETE' }); ok++; }
      catch (e) { erros.push(msgErro(e)); }
    }
    state.selecionados.clear();
    if (ok) toast(`${ok} funcionário(s) enviado(s) para a lixeira.`, 'success');
    if (erros.length) toast(`${erros.length} não excluído(s): ${erros[0]}`, 'warning');
    await loadList();
  }, 'Excluir');
}

async function excluirFuncionario(id, nome) {
  confirmar('Excluir funcionário', `Enviar <strong>${escapeHtml(nome)}</strong> para a lixeira (soft delete)?`, async () => {
    try {
      await api(`/funcionarios/${id}`, { method: 'DELETE' });
      state.selecionados.delete(Number(id));
      toast('Funcionário enviado para a lixeira.', 'success');
      const modalDetalhe = $('#modal-detalhe');
      if (state.detailId === Number(id) && modalDetalhe.classList.contains('show')) state.modals.detalhe.hide();
      await onHash(true);
    } catch (e) { toast(msgErro(e), 'danger'); }
  }, 'Excluir');
}

/* ------------------------------ funcionário: modal ------------------------------ */
function clearFormErrors(form) {
  form.classList.remove('was-validated');
  $$('.is-invalid', form).forEach((el) => el.classList.remove('is-invalid'));
  $$('.invalid-feedback', form).forEach((el) => { if (el.dataset.err) el.textContent = ''; });
  const geral = $('.alert-danger', form);
  if (geral) geral.classList.add('d-none');
}
function showFormErrors(form, prefix, erros) {
  Object.entries(erros).forEach(([campo, msg]) => {
    const input = document.getElementById(`${prefix}-${campo}`);
    const fb = form.querySelector(`.invalid-feedback[data-err="${campo}"]`);
    if (input) input.classList.add('is-invalid');
    if (fb) fb.textContent = Array.isArray(msg) ? msg.join(' ') : String(msg);
  });
  const primeiro = $('.is-invalid', form);
  if (primeiro) primeiro.focus();
}

function fillSelect(sel, items, valueKey, labelFn, placeholder = 'Selecione…') {
  sel.innerHTML = `<option value="">${placeholder}</option>` + items.map((i) => `<option value="${i[valueKey]}">${escapeHtml(labelFn(i))}</option>`).join('');
}

function filtrarCargosModal(selectedCargoId = '') {
  const dept = $('#f-departamento_id').value;
  const lista = state.deps.cargos.filter((c) => !dept || String(c.departamento_id) === String(dept));
  fillSelect($('#f-cargo_id'), lista, 'id', (c) => `${c.titulo} (${c.nivel})`);
  if (selectedCargoId) $('#f-cargo_id').value = String(selectedCargoId);
}

async function openFuncionarioModal(id = null) {
  await ensureDeps();
  const form = $('#form-funcionario');
  form.reset();
  clearFormErrors(form);
  fillSelect($('#f-departamento_id'), state.deps.departamentos, 'id', (d) => `${d.nome} (${d.sigla})`);
  $('#f-id').value = '';
  $('#titulo-funcionario').textContent = id ? 'Editar funcionário' : 'Novo funcionário';
  if (id) {
    try {
      const r = await api(`/funcionarios/${id}`);
      const x = r.funcionario;
      if (x.excluido_em) { toast('Funcionário está na lixeira. Restaure antes de editar.', 'warning'); return; }
      $('#f-id').value = x.id;
      $('#f-nome').value = x.nome || '';
      $('#f-cpf').value = cpfMask(x.cpf || '');
      $('#f-data_nascimento').value = (x.data_nascimento || '').slice(0, 10);
      $('#f-email').value = x.email || '';
      $('#f-telefone').value = x.telefone || '';
      $('#f-celular').value = x.celular || '';
      $('#f-cep').value = x.cep ? cepMask(x.cep) : '';
      ['logradouro', 'numero', 'complemento', 'bairro', 'cidade', 'uf'].forEach((k) => { $('#f-' + k).value = x[k] || ''; });
      $('#f-departamento_id').value = String(x.departamento_id);
      filtrarCargosModal(x.cargo_id);
      $('#f-salario').value = x.salario;
      $('#f-data_admissao').value = (x.data_admissao || '').slice(0, 10);
      $('#f-status').value = x.status;
      $('#f-observacoes').value = x.observacoes || '';
    } catch (e) { toast(msgErro(e), 'danger'); return; }
  } else {
    filtrarCargosModal();
    $('#f-data_admissao').value = hojeISO();
    $('#f-status').value = 'ATIVO';
  }
  state.modals.funcionario.show();
}

async function submitFuncionario(ev) {
  ev.preventDefault();
  const form = ev.currentTarget;
  clearFormErrors(form);
  const prefix = 'f';
  const id = $('#f-id').value;
  const dados = {
    nome: $('#f-nome').value.trim(),
    cpf: onlyDigits($('#f-cpf').value),
    data_nascimento: $('#f-data_nascimento').value,
    email: $('#f-email').value.trim().toLowerCase(),
    telefone: $('#f-telefone').value.trim() || null,
    celular: $('#f-celular').value.trim() || null,
    cep: onlyDigits($('#f-cep').value) || null,
    logradouro: $('#f-logradouro').value.trim() || null,
    numero: $('#f-numero').value.trim() || null,
    complemento: $('#f-complemento').value.trim() || null,
    bairro: $('#f-bairro').value.trim() || null,
    cidade: $('#f-cidade').value.trim() || null,
    uf: ($('#f-uf').value.trim() || '').toUpperCase() || null,
    departamento_id: Number($('#f-departamento_id').value) || null,
    cargo_id: Number($('#f-cargo_id').value) || null,
    salario: $('#f-salario').value === '' ? null : Number($('#f-salario').value),
    data_admissao: $('#f-data_admissao').value,
    status: $('#f-status').value,
    observacoes: $('#f-observacoes').value.trim() || null,
  };
  const erros = {};
  if (!dados.nome || dados.nome.length < 3) erros.nome = 'Informe o nome completo (mínimo 3 caracteres).';
  if (!cpfValido(dados.cpf)) erros.cpf = 'CPF inválido.';
  if (!dados.data_nascimento) erros.data_nascimento = 'Informe a data de nascimento.';
  else if (dados.data_nascimento > hojeISO()) erros.data_nascimento = 'A data não pode estar no futuro.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(dados.email)) erros.email = 'E-mail inválido.';
  if (!dados.departamento_id) erros.departamento_id = 'Selecione o departamento.';
  if (!dados.cargo_id) erros.cargo_id = 'Selecione o cargo.';
  if (dados.salario === null || !(dados.salario >= 0)) erros.salario = 'Informe um salário válido.';
  if (!dados.data_admissao) erros.data_admissao = 'Informe a data de admissão.';
  else if (dados.data_admissao > hojeISO()) erros.data_admissao = 'A data não pode estar no futuro.';
  if (dados.uf && dados.uf.length !== 2) erros.uf = 'UF deve ter 2 letras.';
  if (dados.cep && dados.cep.length !== 8) erros.cep = 'CEP deve ter 8 dígitos.';
  if (Object.keys(erros).length) { showFormErrors(form, prefix, erros); return; }

  const btn = $('#btn-salvar-funcionario');
  btn.disabled = true;
  try {
    if (id) await api(`/funcionarios/${id}`, { method: 'PUT', body: dados });
    else await api('/funcionarios', { method: 'POST', body: dados });
    state.modals.funcionario.hide();
    toast(id ? 'Funcionário atualizado com sucesso.' : 'Funcionário cadastrado com sucesso.', 'success');
    await onHash(true);
  } catch (e) {
    if (e && e.status === 422 && e.data && e.data.detalhes) showFormErrors(form, prefix, e.data.detalhes);
    else {
      const geral = $('#form-erro-geral');
      if (geral) { geral.textContent = msgErro(e); geral.classList.remove('d-none'); }
      toast(msgErro(e), 'danger');
    }
  } finally {
    btn.disabled = false;
  }
}

async function buscarCep() {
  const cep = onlyDigits($('#f-cep').value);
  if (cep.length !== 8) return;
  try {
    const r = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
    if (!r.ok) return;
    const d = await r.json();
    if (d.erro) { toast('CEP não encontrado na base do ViaCEP.', 'warning'); return; }
    $('#f-logradouro').value = d.logradouro || $('#f-logradouro').value;
    $('#f-bairro').value = d.bairro || $('#f-bairro').value;
    $('#f-cidade').value = d.localidade || $('#f-cidade').value;
    $('#f-uf').value = d.uf || $('#f-uf').value;
    $('#f-numero').focus();
  } catch (e) { /* sem internet ou ViaCEP fora: preenchimento manual */ }
}

/* ------------------------------ detalhe + dependentes ------------------------------ */
async function openDetail(id) {
  state.detailId = Number(id);
  state.modals.detalhe.show();
  $('#detalhe-body').innerHTML = '<div class="text-center py-5 text-secondary"><span class="spin"></span> Carregando…</div>';
  try {
    const r = await api(`/funcionarios/${id}`);
    const f = r.funcionario;
    state.detailFunc = f;
    let hist = null;
    try { const h = await api(`/auditoria?tabela=funcionarios&registro_id=${id}&limite=8`); hist = h.dados; } catch (e) { hist = null; }
    renderDetalhe(f, hist);
  } catch (e) {
    $('#detalhe-body').innerHTML = `<div class="alert alert-danger mb-0">${escapeHtml(msgErro(e))}</div>`;
  }
}

function resumoAuditoria(a) {
  const novo = a.dados_novos || {}; const velho = a.dados_anteriores || {};
  const partes = [];
  if (a.tabela === 'funcionarios') {
    if (novo.nome && velho.nome && novo.nome !== velho.nome) partes.push(`nome: ${velho.nome} → ${novo.nome}`);
    if (novo.salario !== undefined && velho.salario !== undefined && Number(novo.salario) !== Number(velho.salario)) partes.push(`salário: ${fmtBRL(velho.salario)} → ${fmtBRL(novo.salario)}`);
    if (novo.status && velho.status && novo.status !== velho.status) partes.push(`status: ${velho.status} → ${novo.status}`);
    if (novo.excluido_em !== undefined && velho.excluido_em !== undefined && String(novo.excluido_em) !== String(velho.excluido_em)) partes.push(novo.excluido_em ? 'enviado para a lixeira' : 'restaurado da lixeira');
    if (a.acao === 'INSERT') partes.push(`cadastrado: ${novo.nome || ''} (${novo.status || ''})`);
    if (a.acao === 'DELETE') partes.push(`excluído definitivamente: ${(a.dados_anteriores || {}).nome || ''}`);
  } else {
    if (a.acao === 'INSERT') partes.push(`dependente incluído: ${novo.nome || ''} (${novo.parentesco || ''})`);
    if (a.acao === 'UPDATE') partes.push(`dependente alterado: ${novo.nome || ''}`);
    if (a.acao === 'DELETE') partes.push(`dependente removido: ${velho.nome || ''}`);
  }
  if (!partes.length) partes.push(Object.keys(novo).length ? JSON.stringify(novo).slice(0, 90) : JSON.stringify(velho).slice(0, 90));
  return partes.join(' · ');
}

function renderDetalhe(f, hist) {
  const endereco = [f.logradouro, f.numero, f.complemento, f.bairro].filter(Boolean).join(', ');
  const cidade = [f.cidade, f.uf].filter(Boolean).join('/');
  const deps = f.dependentes || [];
  const podeEditar = state.usuario && ['ADMIN', 'RH'].includes(state.usuario.papel);

  $('#detalhe-body').innerHTML = `
    <div class="d-flex flex-wrap align-items-center gap-3 mb-3">
      <div class="avatar avatar-lg">${escapeHtml(iniciais(f.nome))}</div>
      <div class="flex-grow-1 min-w-0">
        <div class="h5 mb-1 fw-bold">${escapeHtml(f.nome)}</div>
        <div class="small text-secondary">${escapeHtml(f.cargo_titulo)} · ${escapeHtml(f.departamento_nome)} (${escapeHtml(f.departamento_sigla)})</div>
      </div>
      <div class="d-flex gap-2 flex-wrap">
        <span class="badge badge-soft text-bg-dark"><i class="bi bi-upc me-1"></i>${escapeHtml(f.matricula)}</span>
        ${statusBadge(f.status)}
      </div>
    </div>
    ${f.excluido_em ? `<div class="alert alert-warning py-2 small"><i class="bi bi-trash3 me-1"></i>Este funcionário está na lixeira desde ${fmtDateTime(f.excluido_em)}.</div>` : ''}

    <div class="row g-3">
      <div class="col-lg-7">
        <div class="card p-3 h-100">
          <div class="fw-semibold mb-2"><i class="bi bi-person-vcard me-1 text-primary"></i>Dados pessoais e profissionais</div>
          <dl class="row detail-grid mb-0">
            <dt class="col-sm-4">CPF</dt><dd class="col-sm-8 mono">${escapeHtml(cpfMask(f.cpf))}</dd>
            <dt class="col-sm-4">Nascimento</dt><dd class="col-sm-8">${fmtDate(f.data_nascimento)} <span class="text-secondary">(${f.idade} anos)</span></dd>
            <dt class="col-sm-4">E-mail</dt><dd class="col-sm-8">${escapeHtml(f.email)}</dd>
            <dt class="col-sm-4">Telefone / Celular</dt><dd class="col-sm-8">${escapeHtml([f.telefone, f.celular].filter(Boolean).join(' · ') || '—')}</dd>
            <dt class="col-sm-4">Endereço</dt><dd class="col-sm-8">${escapeHtml(endereco || '—')}${cidade ? `<br>${escapeHtml(cidade)}${f.cep ? ' · CEP ' + escapeHtml(cepMask(f.cep)) : ''}` : ''}</dd>
            <dt class="col-sm-4">Admissão</dt><dd class="col-sm-8">${fmtDate(f.data_admissao)}${f.data_demissao ? ` <span class="text-secondary">(desligamento: ${fmtDate(f.data_demissao)})</span>` : ''}</dd>
            <dt class="col-sm-4">Salário</dt><dd class="col-sm-8 fw-semibold">${fmtBRL(f.salario)}</dd>
            <dt class="col-sm-4">Observações</dt><dd class="col-sm-8">${escapeHtml(f.observacoes || '—')}</dd>
          </dl>
        </div>
      </div>
      <div class="col-lg-5">
        <div class="dep-card h-100">
          <div class="d-flex justify-content-between align-items-center mb-2">
            <div class="fw-semibold"><i class="bi bi-person-hearts me-1 text-primary"></i>Dependentes <span class="badge text-bg-secondary ms-1">${deps.length}</span></div>
            ${podeEditar && !f.excluido_em ? '<button class="btn btn-sm btn-outline-primary" data-dep-action="novo"><i class="bi bi-plus-lg me-1"></i>Adicionar</button>' : ''}
          </div>
          ${deps.length ? `<div class="d-flex flex-column gap-2">${deps.map((dep) => `
            <div class="d-flex align-items-start gap-2 border rounded-3 p-2 bg-body-tertiary">
              <div class="flex-grow-1 min-w-0">
                <div class="fw-semibold small text-truncate">${escapeHtml(dep.nome)}</div>
                <div class="func-sub">${escapeHtml(PARENTESCOS[dep.parentesco] || dep.parentesco)} · ${fmtDate(dep.data_nascimento)} (${dep.idade} anos)</div>
                <div class="d-flex gap-1 flex-wrap mt-1">
                  ${dep.deficiente ? '<span class="badge badge-soft text-bg-info">PcD</span>' : ''}
                  ${dep.estudante ? '<span class="badge badge-soft text-bg-primary">Estudante</span>' : ''}
                  ${dep.cpf ? `<span class="badge badge-soft text-bg-light mono">CPF ${escapeHtml(cpfMask(dep.cpf))}</span>` : ''}
                </div>
              </div>
              ${podeEditar ? `<div class="d-flex gap-1">
                <button class="btn btn-sm btn-outline-secondary" data-dep-action="editar" data-dep-id="${dep.id}" title="Editar dependente"><i class="bi bi-pencil"></i></button>
                <button class="btn btn-sm btn-outline-danger" data-dep-action="excluir" data-dep-id="${dep.id}" data-nome="${escapeHtml(dep.nome)}" title="Remover dependente"><i class="bi bi-x-lg"></i></button>
              </div>` : ''}
            </div>`).join('')}</div>`
            : '<div class="empty-state py-3"><i class="bi bi-person-plus d-block mb-1"></i>Nenhum dependente cadastrado.</div>'}
        </div>
      </div>
      <div class="col-12">
        <div class="card p-3">
          <div class="fw-semibold mb-2"><i class="bi bi-clock-history me-1 text-primary"></i>Histórico de alterações (trigger de auditoria)</div>
          ${hist === null ? '<div class="small text-secondary">Histórico disponível para perfis ADMIN e RH.</div>'
            : hist.length ? `<div class="d-flex flex-column gap-2">${hist.map((a) => `
              <div class="timeline-item">
                <div class="small">${escapeHtml(resumoAuditoria(a))}</div>
                <div class="func-sub">${fmtDateTime(a.criado_em)} · ${escapeHtml(a.tabela)} #${a.registro_id ?? '—'} · ${escapeHtml(a.acao)}</div>
              </div>`).join('')}</div>`
            : '<div class="small text-secondary">Nenhuma alteração registrada ainda.</div>'}
        </div>
      </div>
    </div>`;
}

function openDependenteModal(fid, dep = null) {
  const form = $('#form-dependente');
  form.reset();
  clearFormErrors(form);
  fillSelect($('#d-parentesco'), Object.entries(PARENTESCOS).map(([v, l]) => ({ v, l })), 'v', (x) => x.l, 'Selecione…');
  $('#d-funcionario_id').value = fid;
  $('#titulo-dependente').textContent = dep ? 'Editar dependente' : 'Novo dependente';
  $('#d-id').value = dep ? dep.id : '';
  if (dep) {
    $('#d-nome').value = dep.nome || '';
    $('#d-data_nascimento').value = (dep.data_nascimento || '').slice(0, 10);
    $('#d-parentesco').value = dep.parentesco || '';
    $('#d-cpf').value = dep.cpf ? cpfMask(dep.cpf) : '';
    $('#d-deficiente').checked = !!dep.deficiente;
    $('#d-estudante').checked = !!dep.estudante;
  }
  state.modals.dependente.show();
}

async function submitDependente(ev) {
  ev.preventDefault();
  const form = ev.currentTarget;
  clearFormErrors(form);
  const id = $('#d-id').value;
  const fid = Number($('#d-funcionario_id').value);
  const dados = {
    nome: $('#d-nome').value.trim(),
    data_nascimento: $('#d-data_nascimento').value,
    parentesco: $('#d-parentesco').value,
    cpf: onlyDigits($('#d-cpf').value) || null,
    deficiente: $('#d-deficiente').checked ? 1 : 0,
    estudante: $('#d-estudante').checked ? 1 : 0,
  };
  const erros = {};
  if (!dados.nome || dados.nome.length < 2) erros.nome = 'Informe o nome do dependente.';
  if (!dados.data_nascimento) erros.data_nascimento = 'Informe a data de nascimento.';
  else if (dados.data_nascimento > hojeISO()) erros.data_nascimento = 'A data não pode estar no futuro.';
  if (!dados.parentesco) erros.parentesco = 'Selecione o parentesco.';
  if (dados.cpf && !cpfValido(dados.cpf)) erros.cpf = 'CPF inválido.';
  if (Object.keys(erros).length) { showFormErrors(form, 'd', erros); return; }
  try {
    if (id) await api(`/dependentes/${id}`, { method: 'PUT', body: dados });
    else await api(`/funcionarios/${fid}/dependentes`, { method: 'POST', body: dados });
    state.modals.dependente.hide();
    toast(id ? 'Dependente atualizado.' : 'Dependente cadastrado.', 'success');
    await openDetail(fid);
    if (state.page === 'funcionarios') loadList();
  } catch (e) {
    if (e && e.status === 422 && e.data && e.data.detalhes) showFormErrors(form, 'd', e.data.detalhes);
    else {
      const geral = $('#dep-erro-geral');
      if (geral) { geral.textContent = msgErro(e); geral.classList.remove('d-none'); }
      toast(msgErro(e), 'danger');
    }
  }
}

/* ------------------------------ lixeira ------------------------------ */
async function renderLixeira() {
  setTopbar('Lixeira', 'Registros excluídos com soft delete — podem ser restaurados', `
    <button class="btn btn-sm btn-outline-secondary" data-top="atualizar"><i class="bi bi-arrow-clockwise"></i> Atualizar</button>`);
  $('#page').innerHTML = '<div class="text-center py-5 text-secondary"><span class="spin"></span> Carregando…</div>';
  const res = await api('/funcionarios?excluidos=1&por_pagina=100&ordenar=id&ordem=desc');
  const rows = res.dados;
  const podeEditar = state.usuario && ['ADMIN', 'RH'].includes(state.usuario.papel);
  $('#page').innerHTML = `
    <div class="card">
      <div class="table-wrap"><table class="table table-hover align-middle mb-0">
        <thead><tr><th>Funcionário</th><th>Departamento / Cargo</th><th>Status</th><th>Excluído em</th><th class="text-end">Ação</th></tr></thead>
        <tbody>${rows.length ? rows.map((f) => `
          <tr>
            <td><div class="d-flex align-items-center gap-2"><div class="avatar">${escapeHtml(iniciais(f.nome))}</div>
              <div><div class="func-nome">${escapeHtml(f.nome)}</div><div class="func-sub"><span class="mono">${escapeHtml(f.matricula)}</span> · ${escapeHtml(f.email)}</div></div></div></td>
            <td><div>${escapeHtml(f.cargo_titulo)}</div><div class="func-sub">${escapeHtml(f.departamento_nome)}</div></td>
            <td>${statusBadge(f.status)}</td>
            <td class="text-nowrap">${fmtDateTime(f.excluido_em)}</td>
            <td class="text-end">${podeEditar ? `<button class="btn btn-sm btn-outline-success" data-action="restaurar" data-id="${f.id}" data-nome="${escapeHtml(f.nome)}"><i class="bi bi-arrow-counterclockwise me-1"></i>Restaurar</button>` : '<span class="text-secondary small">—</span>'}</td>
          </tr>`).join('') : '<tr><td colspan="5"><div class="empty-state"><i class="bi bi-trash3 d-block mb-2"></i>A lixeira está vazia.</div></td></tr>'}
        </tbody>
      </table></div>
    </div>`;
}

async function restaurarFuncionario(id, nome) {
  confirmar('Restaurar funcionário', `Restaurar <strong>${escapeHtml(nome)}</strong> da lixeira?`, async () => {
    try {
      await api(`/funcionarios/${id}/restaurar`, { method: 'POST' });
      toast('Funcionário restaurado com sucesso.', 'success');
      await onHash(true);
    } catch (e) { toast(msgErro(e), 'danger'); }
  }, 'Restaurar', 'btn-success');
}

/* ------------------------------ auditoria ------------------------------ */
async function renderAuditoria() {
  setTopbar('Auditoria', 'Trilha de alterações gerada por triggers no banco (INSERT / UPDATE / DELETE)', `
    <button class="btn btn-sm btn-outline-secondary" data-top="atualizar"><i class="bi bi-arrow-clockwise"></i> Atualizar</button>`);
  $('#page').innerHTML = '<div class="text-center py-5 text-secondary"><span class="spin"></span> Carregando…</div>';
  let res;
  try { res = await api('/auditoria?limite=60'); }
  catch (e) {
    if (e && e.status === 403) { $('#page').innerHTML = '<div class="alert alert-warning"><i class="bi bi-shield-lock me-1"></i>A trilha de auditoria está disponível apenas para perfis <strong>ADMIN</strong> e <strong>RH</strong>.</div>'; return; }
    throw e;
  }
  const acaoCls = { INSERT: 'text-bg-success', UPDATE: 'text-bg-info', DELETE: 'text-bg-danger' };
  $('#page').innerHTML = `
    <div class="card">
      <div class="table-wrap"><table class="table table-hover align-middle mb-0">
        <thead><tr><th>#</th><th>Quando</th><th>Tabela</th><th>Registro</th><th>Ação</th><th>Usuário</th><th>Detalhes</th></tr></thead>
        <tbody>${res.dados.length ? res.dados.map((a) => `
          <tr>
            <td class="text-secondary">${a.id}</td>
            <td class="text-nowrap">${fmtDateTime(a.criado_em)}</td>
            <td><span class="mono">${escapeHtml(a.tabela)}</span></td>
            <td>${a.registro_id ?? '—'}</td>
            <td><span class="badge badge-soft ${acaoCls[a.acao] || 'text-bg-secondary'}">${escapeHtml(a.acao)}</span></td>
            <td>${escapeHtml(a.usuario)}</td>
            <td class="small text-secondary" style="max-width:420px">${escapeHtml(resumoAuditoria(a))}</td>
          </tr>`).join('') : '<tr><td colspan="7"><div class="empty-state"><i class="bi bi-clock-history d-block mb-2"></i>Nenhum registro de auditoria ainda. Faça alterações para gerar a trilha.</div></td></tr>'}
        </tbody>
      </table></div>
    </div>`;
}

/* ------------------------------ CSV extras (stack PHP) ------------------------------ */
function verificarStackPhp(extra) {
  if (state.backendStack && state.backendStack !== 'php') {
    toast(`${extra} é um extra da stack de referência PHP (backend atual: ${state.backendStack}).`, 'warning');
    return false;
  }
  return true;
}
async function exportarCsv() {
  if (!verificarStackPhp('Exportar CSV')) return;
  try {
    const res = await fetch(state.apiBase + '/funcionarios/export.csv', { headers: { Authorization: 'Bearer ' + state.token } });
    if (!res.ok) throw { data: await res.json().catch(() => ({})) };
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'funcionarios.csv';
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
    toast('CSV exportado.', 'success');
  } catch (e) { toast(msgErro(e), 'danger'); }
}
function baixarModeloCsv() {
  const csv = 'nome;cpf;data_nascimento;email;departamento_id;cargo_id;salario;data_admissao;status\n'
    + 'Maria Exemplo da Silva;52998224725;1992-05-14;maria.exemplo@empresa.local;1;1;4200.00;2024-03-01;ATIVO\n';
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'modelo-funcionarios.csv';
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}
async function importarCsv(file) {
  if (!file) return;
  if (!verificarStackPhp('Importar CSV')) return;
  try {
    const texto = await file.text();
    const r = await api('/funcionarios/import', { method: 'POST', body: { csv: texto } });
    let msg = `${r.importados} de ${r.total_linhas} linha(s) importada(s).`;
    if (r.erros && r.erros.length) {
      msg += ` ${r.erros.length} com erro.`;
      toast(msg, 'warning');
      alert('Linhas com erro:\n\n' + r.erros.slice(0, 12).map((x) => `Linha ${x.linha}: ${x.erro}`).join('\n'));
    } else toast(msg, 'success');
    await onHash(true);
  } catch (e) { toast(msgErro(e), 'danger'); }
  finally { const inp = $('#import-file'); if (inp) inp.value = ''; }
}

/* ------------------------------ confirmação ------------------------------ */
function confirmar(titulo, textoHtml, cb, btnLabel = 'Confirmar', btnCls = 'btn-danger') {
  $('#confirmar-titulo').textContent = titulo;
  $('#confirmar-texto').innerHTML = textoHtml;
  const ok = $('#confirmar-ok');
  ok.textContent = btnLabel;
  ok.className = 'btn ' + btnCls;
  state.confirmCb = cb;
  state.modals.confirmar.show();
}

/* ------------------------------ eventos estáticos ------------------------------ */
function bindEvents() {
  $('#login-form').addEventListener('submit', doLogin);
  $$('.cred').forEach((b) => b.addEventListener('click', () => {
    $('#login-email').value = b.dataset.email;
    $('#login-senha').value = b.dataset.senha;
  }));
  $('#logout-btn').addEventListener('click', () => logout(false));

  $('#backend-select').addEventListener('change', (ev) => {
    const v = ev.target.value;
    const custom = $('#backend-custom');
    if (v === 'custom') { custom.classList.remove('d-none'); custom.value = state.apiBase; custom.focus(); return; }
    custom.classList.add('d-none');
    applyBackend(baseFromSelect(v));
  });
  $('#backend-custom').addEventListener('change', (ev) => applyBackend(ev.target.value));

  $('#theme-toggle').addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-bs-theme');
    applyTheme(cur === 'dark' ? 'light' : 'dark');
    if (state.page === 'dashboard') onHash(true);
  });

  window.addEventListener('hashchange', () => onHash());

  // topbar (ações delegadas)
  $('#topbar-actions').addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-top]');
    if (!btn) return;
    const top = btn.dataset.top;
    if (top === 'atualizar') onHash(true);
    else if (top === 'incluir') openFuncionarioModal();
    else if (top === 'exportar') exportarCsv();
    else if (top === 'modelo') baixarModeloCsv();
    else if (top === 'importar') $('#import-file').click();
  });
  $('#topbar-actions').addEventListener('change', (ev) => {
    if (ev.target.id === 'import-file') importarCsv(ev.target.files[0]);
  });

  // página (cliques)
  $('#page').addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-action]');
    if (!el) return;
    const act = el.dataset.action;
    const L = state.list;
    if (act === 'pagina') {
      const p = Number(el.dataset.pag);
      if (p >= 1 && p !== L.pagina) { L.pagina = p; loadList(); }
    } else if (act === 'ordenar') {
      const col = el.dataset.col;
      if (L.ordenar === col) L.ordem = L.ordem === 'asc' ? 'desc' : 'asc';
      else { L.ordenar = col; L.ordem = 'asc'; }
      L.pagina = 1; loadList();
    } else if (act === 'limpar-filtros') {
      Object.assign(L, { busca: '', departamento_id: '', cargo_id: '', status: '', pagina: 1 });
      state.selecionados.clear();
      renderFuncionarios();
    } else if (act === 'ver') {
      openDetail(Number(el.dataset.id));
    } else if (act === 'editar') {
      openFuncionarioModal(Number(el.dataset.id));
    } else if (act === 'excluir') {
      excluirFuncionario(Number(el.dataset.id), el.dataset.nome || '');
    } else if (act === 'restaurar') {
      restaurarFuncionario(Number(el.dataset.id), el.dataset.nome || '');
    } else if (act === 'limpar-selecao') {
      state.selecionados.clear();
      $$('#tabela-card .row-check').forEach((c) => { c.checked = false; });
      const chk = $('#chk-todos');
      if (chk) { chk.checked = false; chk.indeterminate = false; }
      updateSelectionBar();
    } else if (act === 'excluir-selecionados') {
      excluirSelecionados();
    }
  });

  // página (checkbox e filtros)
  $('#page').addEventListener('change', (ev) => {
    const t = ev.target;
    const L = state.list;
    if (t.id === 'chk-todos') {
      $$('#tabela-card .row-check').forEach((c) => {
        const id = Number(c.dataset.id);
        if (t.checked) state.selecionados.add(id); else state.selecionados.delete(id);
        c.checked = t.checked;
      });
      updateSelectionBar();
    } else if (t.classList.contains('row-check')) {
      const id = Number(t.dataset.id);
      if (t.checked) state.selecionados.add(id); else state.selecionados.delete(id);
      updateSelectionBar();
      const rows = $$('#tabela-card .row-check');
      const chk = $('#chk-todos');
      if (chk) {
        const marcados = rows.filter((c) => c.checked).length;
        chk.checked = rows.length > 0 && marcados === rows.length;
        chk.indeterminate = marcados > 0 && marcados < rows.length;
      }
    } else if (t.id === 'filtro-depto') {
      L.departamento_id = t.value; L.cargo_id = ''; L.pagina = 1;
      const cargoSel = $('#filtro-cargo');
      const lista = state.deps.cargos.filter((c) => !L.departamento_id || String(c.departamento_id) === String(L.departamento_id));
      fillSelect(cargoSel, lista, 'id', (c) => c.titulo, 'Todos');
      cargoSel.value = '';
      loadList();
    } else if (t.id === 'filtro-cargo') {
      L.cargo_id = t.value; L.pagina = 1; loadList();
    } else if (t.id === 'filtro-status') {
      L.status = t.value; L.pagina = 1; loadList();
    }
  });

  // página (busca com debounce)
  $('#page').addEventListener('input', (ev) => {
    if (ev.target.id !== 'filtro-busca') return;
    const val = ev.target.value;
    clearTimeout(state.buscaTimer);
    state.buscaTimer = setTimeout(() => {
      state.list.busca = val.trim();
      state.list.pagina = 1;
      loadList();
    }, 350);
  });

  // modal funcionário
  $('#form-funcionario').addEventListener('submit', submitFuncionario);
  $('#f-departamento_id').addEventListener('change', () => { filtrarCargosModal(); });
  $('#f-cargo_id').addEventListener('change', () => {
    if ($('#f-id').value) return;
    const cid = Number($('#f-cargo_id').value);
    const cargo = state.deps.cargos.find((c) => c.id === cid);
    if (cargo && !$('#f-salario').value) $('#f-salario').value = cargo.salario_base_min;
  });
  $('#f-cpf').addEventListener('input', (ev) => { ev.target.value = cpfMask(ev.target.value); });
  $('#f-cep').addEventListener('input', (ev) => { ev.target.value = cepMask(ev.target.value); });
  $('#f-cep').addEventListener('blur', buscarCep);

  // modal detalhe
  $('#detalhe-body').addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-dep-action]');
    if (!el || !state.detailFunc) return;
    const fid = state.detailFunc.id;
    const act = el.dataset.depAction;
    if (act === 'novo') openDependenteModal(fid);
    else if (act === 'editar') {
      const dep = (state.detailFunc.dependentes || []).find((d) => d.id === Number(el.dataset.depId));
      if (dep) openDependenteModal(fid, dep);
    } else if (act === 'excluir') {
      confirmar('Remover dependente', `Remover o dependente <strong>${escapeHtml(el.dataset.nome || '')}</strong>?`, async () => {
        try {
          await api(`/dependentes/${el.dataset.depId}`, { method: 'DELETE' });
          toast('Dependente removido.', 'success');
          await openDetail(fid);
          if (state.page === 'funcionarios') loadList();
        } catch (e) { toast(msgErro(e), 'danger'); }
      }, 'Remover');
    }
  });
  $('#btn-editar-do-detalhe').addEventListener('click', () => {
    if (!state.detailId) return;
    const id = state.detailId;
    state.modals.detalhe.hide();
    openFuncionarioModal(id);
  });

  // modal dependente
  $('#form-dependente').addEventListener('submit', submitDependente);
  $('#d-cpf').addEventListener('input', (ev) => { ev.target.value = cpfMask(ev.target.value); });

  // confirmar
  $('#confirmar-ok').addEventListener('click', async () => {
    const cb = state.confirmCb;
    state.confirmCb = null;
    state.modals.confirmar.hide();
    if (cb) await cb();
  });
}

/* ------------------------------ boot ------------------------------ */
function initModals() {
  ['funcionario', 'detalhe', 'dependente', 'confirmar'].forEach((k) => {
    const el = document.getElementById('modal-' + k);
    if (el) state.modals[k] = bootstrap.Modal.getOrCreateInstance(el, { backdrop: 'static', keyboard: k !== 'detalhe' });
  });
}

async function boot() {
  initModals();
  bindEvents();
  applyTheme(localStorage.getItem('lab_theme') || 'light');
  if (state.token) {
    try {
      const r = await api('/auth/me');
      state.usuario = r.usuario;
      enterApp();
      return;
    } catch (e) {
      state.token = null; state.usuario = null;
      localStorage.removeItem('lab_token'); localStorage.removeItem('lab_usuario');
    }
  }
  showLogin();
}

document.addEventListener('DOMContentLoaded', boot);
