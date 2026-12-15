'use strict';
/**
 * funcionarios-lab | API Node.js (Express 5 + node:sqlite nativo, sem ORM)
 * Implementa o MESMO contrato /api/v1 da stack de referência PHP.
 * Porta padrão: 3001 (env PORT). Banco: data/empresa.sqlite (env LAB_DB_PATH).
 */
const express = require('express');
const crypto = require('node:crypto');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const STACK = 'node';
const PORT = Number(process.env.PORT || 3001);
const SECRET = process.env.JWT_SECRET || 'funcionarios-lab-secret-2026';
const DB_PATH = process.env.LAB_DB_PATH || path.resolve(__dirname, '../../data/empresa.sqlite');
const STATUS_VALIDOS = ['ATIVO', 'FERIAS', 'AFASTADO', 'DESLIGADO'];
const PARENTESCOS = ['FILHO', 'FILHA', 'CONJUGE', 'COMPANHEIRO', 'ENTEADO', 'ENTEADA', 'PAI', 'MAE', 'OUTRO'];

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

class HttpError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; }
}
const one = (sql, ...p) => db.prepare(sql).get(...p);
const all = (sql, ...p) => db.prepare(sql).all(...p);
const run = (sql, ...p) => db.prepare(sql).run(...p);
const hoje = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const onlyDigits = (v) => String(v ?? '').replace(/\D+/g, '');
const strOrNull = (v, max = 160) => { if (v === null || v === undefined) return null; const s = String(v).trim(); return s ? s.slice(0, max) : null; };
const b64url = (buf) => Buffer.from(buf).toString('base64url');

function jwtSign(payload) {
  const h = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const b = b64url(JSON.stringify(payload));
  const s = crypto.createHmac('sha256', SECRET).update(`${h}.${b}`).digest('base64url');
  return `${h}.${b}.${s}`;
}
function jwtVerify(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const exp = crypto.createHmac('sha256', SECRET).update(`${parts[0]}.${parts[1]}`).digest('base64url');
  const a = Buffer.from(exp), b = Buffer.from(parts[2]);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (!p.exp || p.exp < Math.floor(Date.now() / 1000)) return null;
    return p;
  } catch { return null; }
}
function pbkdf2Check(senha, stored) {
  const p = String(stored).split('$');
  if (p.length !== 4 || p[0] !== 'pbkdf2_sha256') return false;
  const salt = Buffer.from(p[2], 'hex');
  const calc = crypto.pbkdf2Sync(senha, salt, Number(p[1]), 32, 'sha256').toString('hex');
  const a = Buffer.from(calc), b = Buffer.from(p[3]);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function cpfValido(cpf) {
  const c = onlyDigits(cpf);
  if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
  for (let t = 9; t < 11; t++) {
    let soma = 0;
    for (let i = 0; i < t; i++) soma += Number(c[i]) * ((t + 1) - i);
    let dv = (soma * 10) % 11; if (dv === 10) dv = 0;
    if (Number(c[t]) !== dv) return false;
  }
  return true;
}
function dataValida(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
function idadeEm(nasc) {
  const [y, m, d] = nasc.split('-').map(Number);
  const h = new Date();
  let age = h.getFullYear() - y;
  if (h.getMonth() + 1 < m || (h.getMonth() + 1 === m && h.getDate() < d)) age--;
  return age;
}
const mapFunc = (r) => ({ ...r, id: Number(r.id), departamento_id: Number(r.departamento_id), cargo_id: Number(r.cargo_id), idade: Number(r.idade), total_dependentes: Number(r.total_dependentes), salario: Number(r.salario) });
const mapDep = (r) => ({ ...r, id: Number(r.id), funcionario_id: Number(r.funcionario_id), deficiente: Number(r.deficiente), estudante: Number(r.estudante), idade: idadeEm(r.data_nascimento) });

function buscarFuncionario(id, comDeps = false) {
  const f = one('SELECT * FROM vw_funcionarios_completo WHERE id = ?', id);
  if (!f) return null;
  const out = mapFunc(f);
  if (comDeps) out.dependentes = all('SELECT * FROM dependentes WHERE funcionario_id = ? ORDER BY data_nascimento, nome', id).map(mapDep);
  return out;
}

function validarFuncionario(inp, ignorarId = null) {
  const erros = {};
  const nome = strOrNull(inp.nome, 160);
  if (!nome || nome.length < 3) erros.nome = 'Informe o nome completo (mínimo 3 caracteres).';
  const cpf = onlyDigits(inp.cpf);
  if (cpf.length !== 11 || !cpfValido(cpf)) erros.cpf = 'CPF inválido.';
  const nasc = inp.data_nascimento;
  if (!dataValida(nasc)) erros.data_nascimento = 'Data de nascimento inválida (use AAAA-MM-DD).';
  else if (nasc > hoje()) erros.data_nascimento = 'A data de nascimento não pode estar no futuro.';
  else { const idade = idadeEm(nasc); if (idade < 16 || idade > 100) erros.data_nascimento = `Idade deve estar entre 16 e 100 anos (calculada: ${idade}).`; }
  const email = (strOrNull(inp.email, 160) || '').toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) erros.email = 'E-mail inválido.';
  const depto = Number.isInteger(Number(inp.departamento_id)) && Number(inp.departamento_id) > 0 ? Number(inp.departamento_id) : null;
  if (!depto) erros.departamento_id = 'Selecione o departamento.';
  else if (!one('SELECT 1 AS x FROM departamentos WHERE id = ?', depto)) erros.departamento_id = 'Departamento não encontrado.';
  const cargo = Number.isInteger(Number(inp.cargo_id)) && Number(inp.cargo_id) > 0 ? Number(inp.cargo_id) : null;
  if (!cargo) erros.cargo_id = 'Selecione o cargo.';
  else {
    const c = one('SELECT departamento_id FROM cargos WHERE id = ?', cargo);
    if (!c) erros.cargo_id = 'Cargo não encontrado.';
    else if (depto && Number(c.departamento_id) !== depto) erros.cargo_id = 'O cargo selecionado não pertence ao departamento escolhido.';
  }
  const salario = inp.salario;
  if (salario === null || salario === undefined || salario === '' || Number.isNaN(Number(salario)) || Number(salario) < 0) erros.salario = 'Salário inválido.';
  const admissao = inp.data_admissao;
  if (!dataValida(admissao)) erros.data_admissao = 'Data de admissão inválida (use AAAA-MM-DD).';
  else if (admissao > hoje()) erros.data_admissao = 'A data de admissão não pode estar no futuro.';
  const status = String(inp.status || 'ATIVO').toUpperCase();
  if (!STATUS_VALIDOS.includes(status)) erros.status = 'Status inválido (ATIVO, FERIAS, AFASTADO ou DESLIGADO).';
  let uf = strOrNull(inp.uf, 2); if (uf) { uf = uf.toUpperCase(); if (!/^[A-Z]{2}$/.test(uf)) erros.uf = 'UF inválida.'; }
  const cep = onlyDigits(inp.cep) || null;
  if (cep && cep.length !== 8) erros.cep = 'CEP deve ter 8 dígitos.';
  if (cpf && one('SELECT id FROM funcionarios WHERE cpf = ? AND id <> ?', cpf, ignorarId || 0)) erros.cpf = 'Já existe um funcionário cadastrado com este CPF.';
  if (email && one('SELECT id FROM funcionarios WHERE lower(email) = ? AND id <> ?', email, ignorarId || 0)) erros.email = 'Já existe um funcionário cadastrado com este e-mail.';
  const dados = {
    nome, cpf, data_nascimento: nasc, email,
    telefone: strOrNull(inp.telefone, 30), celular: strOrNull(inp.celular, 30), cep,
    logradouro: strOrNull(inp.logradouro), numero: strOrNull(inp.numero, 20), complemento: strOrNull(inp.complemento, 80),
    bairro: strOrNull(inp.bairro, 80), cidade: strOrNull(inp.cidade, 80), uf: uf || null,
    departamento_id: depto, cargo_id: cargo, salario: Math.round(Number(salario) * 100) / 100,
    data_admissao: admissao, status, observacoes: strOrNull(inp.observacoes, 1000),
  };
  return [dados, erros];
}
function inserirFuncionario(d) {
  const info = run(`INSERT INTO funcionarios(matricula, nome, cpf, data_nascimento, email, telefone, celular, cep, logradouro, numero,
      complemento, bairro, cidade, uf, departamento_id, cargo_id, salario, data_admissao, data_demissao, status, observacoes)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    'TMP-' + crypto.randomBytes(6).toString('hex'), d.nome, d.cpf, d.data_nascimento, d.email, d.telefone, d.celular, d.cep,
    d.logradouro, d.numero, d.complemento, d.bairro, d.cidade, d.uf, d.departamento_id, d.cargo_id, d.salario, d.data_admissao,
    d.status === 'DESLIGADO' ? hoje() : null, d.status, d.observacoes);
  const id = Number(info.lastInsertRowid);
  run('UPDATE funcionarios SET matricula = ? WHERE id = ?', 'F' + String(id).padStart(5, '0'), id);
  return id;
}
function validarDependente(inp, ignorarId = null) {
  const erros = {};
  const nome = strOrNull(inp.nome, 160);
  if (!nome || nome.length < 2) erros.nome = 'Informe o nome do dependente.';
  const nasc = inp.data_nascimento;
  if (!dataValida(nasc)) erros.data_nascimento = 'Data de nascimento inválida (use AAAA-MM-DD).';
  else if (nasc > hoje()) erros.data_nascimento = 'A data de nascimento não pode estar no futuro.';
  else if (idadeEm(nasc) > 110) erros.data_nascimento = 'Data de nascimento improvável (mais de 110 anos).';
  const parentesco = String(inp.parentesco || '').toUpperCase();
  if (!PARENTESCOS.includes(parentesco)) erros.parentesco = 'Parentesco inválido.';
  const cpf = onlyDigits(inp.cpf) || null;
  if (cpf) {
    if (!cpfValido(cpf)) erros.cpf = 'CPF do dependente inválido.';
    else if (one('SELECT id FROM dependentes WHERE cpf = ? AND id <> ?', cpf, ignorarId || 0)) erros.cpf = 'Já existe um dependente cadastrado com este CPF.';
  }
  const dados = { nome, data_nascimento: nasc, parentesco, cpf, deficiente: inp.deficiente ? 1 : 0, estudante: inp.estudante ? 1 : 0 };
  return [dados, erros];
}

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
  res.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();
  next();
});
app.use(express.json({ limit: '32kb' }));
app.use((err, req, res, next) => { // JSON inválido
  if (err && err.type === 'entity.parse.failed') return res.status(400).json({ erro: 'JSON inválido no corpo da requisição.' });
  next(err);
});

const h = (fn) => (req, res, next) => { try { fn(req, res, next); } catch (e) {
  if (e instanceof HttpError) return res.status(e.status).json({ erro: e.message, ...e.extra });
  console.error('[node api]', e); res.status(500).json({ erro: 'Erro interno: ' + e.message });
} };
function auth(roles = []) {
  return (req, res, next) => {
    const hd = req.headers.authorization || '';
    const m = /^Bearer\s+(.+)$/i.exec(hd);
    if (!m) return res.status(401).json({ erro: 'Token de autenticação ausente.' });
    const p = jwtVerify(m[1].trim());
    if (!p) return res.status(401).json({ erro: 'Token inválido ou expirado.' });
    if (roles.length && !roles.includes(p.papel)) return res.status(403).json({ erro: `Acesso negado para o seu perfil (${p.papel}).` });
    req.user = p; next();
  };
}
const bad = (erros) => { throw new HttpError(422, 'Erro de validação', { detalhes: erros }); };
const W = ['ADMIN', 'RH'];

// ---------------- públicas ----------------
app.get('/api/v1/health', h((req, res) => {
  const ok = one('SELECT 1 AS x').x === 1;
  res.json({ status: ok ? 'ok' : 'erro', stack: STACK, versao: '1.0', banco: 'sqlite', hora: new Date().toISOString() });
}));
app.post('/api/v1/auth/login', h((req, res) => {
  const email = String((req.body || {}).email || '').trim().toLowerCase();
  const senha = String((req.body || {}).senha || '');
  const u = one('SELECT * FROM usuarios WHERE lower(email) = ? AND ativo = 1', email);
  if (!u || !pbkdf2Check(senha, u.senha_hash)) throw new HttpError(401, 'Credenciais inválidas.');
  const now = Math.floor(Date.now() / 1000);
  const payload = { sub: Number(u.id), nome: u.nome, email: u.email, papel: u.papel, iat: now, exp: now + 7200, stack: STACK };
  res.json({ token: jwtSign(payload), usuario: { id: Number(u.id), nome: u.nome, email: u.email, papel: u.papel } });
}));

// ---------------- autenticadas ----------------
app.get('/api/v1/auth/me', auth(), h((req, res) => res.json({ usuario: { id: req.user.sub, nome: req.user.nome, email: req.user.email, papel: req.user.papel } })));

app.get('/api/v1/departamentos', auth(), h((req, res) => {
  const rows = all(`SELECT d.id, d.nome, d.sigla, d.centro_custo, d.ativo,
    (SELECT COUNT(*) FROM funcionarios f WHERE f.departamento_id = d.id AND f.excluido_em IS NULL) AS total_funcionarios
    FROM departamentos d ORDER BY d.nome`).map((r) => ({ ...r, id: Number(r.id), ativo: Number(r.ativo), total_funcionarios: Number(r.total_funcionarios) }));
  res.json({ dados: rows });
}));
app.get('/api/v1/cargos', auth(), h((req, res) => {
  let sql = `SELECT c.id, c.titulo, c.nivel, c.salario_base_min, c.salario_base_max, c.departamento_id, d.nome AS departamento_nome
    FROM cargos c JOIN departamentos d ON d.id = c.departamento_id`;
  const p = [];
  if (req.query.departamento_id) { sql += ' WHERE c.departamento_id = ?'; p.push(Number(req.query.departamento_id)); }
  sql += ' ORDER BY d.nome, c.titulo';
  const rows = all(sql, ...p).map((r) => ({ ...r, id: Number(r.id), departamento_id: Number(r.departamento_id), salario_base_min: Number(r.salario_base_min), salario_base_max: r.salario_base_max === null ? null : Number(r.salario_base_max) }));
  res.json({ dados: rows });
}));

app.get('/api/v1/funcionarios', auth(), h((req, res) => {
  const q = req.query;
  const where = []; const params = [];
  const excluidos = String(q.excluidos || '0') === '1';
  where.push(excluidos ? 'v.excluido_em IS NOT NULL' : 'v.excluido_em IS NULL');
  const busca = String(q.busca || '').trim();
  if (busca) {
    const like = '%' + busca + '%'; const dig = onlyDigits(busca);
    where.push("(v.nome LIKE ? OR v.email LIKE ? OR v.matricula LIKE ? OR REPLACE(REPLACE(REPLACE(v.cpf,'.',''),'-',''),' ','') LIKE ?)");
    params.push(like, like, like, '%' + (dig || busca) + '%');
  }
  if (q.departamento_id) { where.push('v.departamento_id = ?'); params.push(Number(q.departamento_id)); }
  if (q.cargo_id) { where.push('v.cargo_id = ?'); params.push(Number(q.cargo_id)); }
  if (q.status) { where.push('v.status = ?'); params.push(String(q.status).toUpperCase()); }
  if (q.idade_min) { where.push('v.idade >= ?'); params.push(Number(q.idade_min)); }
  if (q.idade_max) { where.push('v.idade <= ?'); params.push(Number(q.idade_max)); }
  const whereSql = 'WHERE ' + where.join(' AND ');
  const ordemMap = { nome: 'v.nome', data_nascimento: 'v.data_nascimento', idade: 'v.idade', salario: 'v.salario', data_admissao: 'v.data_admissao', status: 'v.status', id: 'v.id', matricula: 'v.matricula' };
  const ordenar = ordemMap[q.ordenar] || 'v.nome';
  const ordem = String(q.ordem || 'asc').toLowerCase() === 'desc' ? 'DESC' : 'ASC';
  const porPagina = Math.max(1, Math.min(100, Number(q.por_pagina) || 10));
  const pagina = Math.max(1, Number(q.pagina) || 1);
  const total = Number(one(`SELECT COUNT(*) AS n FROM vw_funcionarios_completo v ${whereSql}`, ...params).n);
  const rows = all(`SELECT v.* FROM vw_funcionarios_completo v ${whereSql} ORDER BY ${ordenar} ${ordem}, v.id ASC LIMIT ${porPagina} OFFSET ${(pagina - 1) * porPagina}`, ...params).map(mapFunc);
  res.json({ dados: rows, paginacao: { pagina, por_pagina: porPagina, total, total_paginas: Math.ceil(total / porPagina) } });
}));

app.post('/api/v1/funcionarios', auth(W), h((req, res) => {
  const [d, erros] = validarFuncionario(req.body || {});
  if (Object.keys(erros).length) bad(erros);
  const id = inserirFuncionario(d);
  res.status(201).json({ funcionario: buscarFuncionario(id, true), mensagem: 'Funcionário cadastrado com sucesso.' });
}));

app.get('/api/v1/funcionarios/:id', auth(), h((req, res) => {
  if (!/^\d+$/.test(req.params.id)) throw new HttpError(404, 'Funcionário não encontrado.');
  const f = buscarFuncionario(Number(req.params.id), true);
  if (!f) throw new HttpError(404, 'Funcionário não encontrado.');
  res.json({ funcionario: f });
}));
app.put('/api/v1/funcionarios/:id', auth(W), h((req, res) => {
  const id = Number(req.params.id);
  const atual = one('SELECT * FROM funcionarios WHERE id = ?', id);
  if (!atual) throw new HttpError(404, 'Funcionário não encontrado.');
  if (atual.excluido_em !== null) throw new HttpError(409, 'Funcionário está na lixeira. Restaure antes de editar.');
  const [d, erros] = validarFuncionario(req.body || {}, id);
  if (Object.keys(erros).length) bad(erros);
  const demissao = d.status === 'DESLIGADO' ? (atual.data_demissao || hoje()) : null;
  run(`UPDATE funcionarios SET nome=?, cpf=?, data_nascimento=?, email=?, telefone=?, celular=?, cep=?, logradouro=?, numero=?,
       complemento=?, bairro=?, cidade=?, uf=?, departamento_id=?, cargo_id=?, salario=?, data_admissao=?, data_demissao=?,
       status=?, observacoes=?, atualizado_em=datetime('now','localtime') WHERE id=?`,
    d.nome, d.cpf, d.data_nascimento, d.email, d.telefone, d.celular, d.cep, d.logradouro, d.numero, d.complemento, d.bairro,
    d.cidade, d.uf, d.departamento_id, d.cargo_id, d.salario, d.data_admissao, demissao, d.status, d.observacoes, id);
  res.json({ funcionario: buscarFuncionario(id, true), mensagem: 'Funcionário atualizado com sucesso.' });
}));
app.delete('/api/v1/funcionarios/:id', auth(W), h((req, res) => {
  const id = Number(req.params.id);
  const f = one('SELECT * FROM funcionarios WHERE id = ?', id);
  if (!f || f.excluido_em !== null) throw new HttpError(404, 'Funcionário não encontrado.');
  const n = Number(one('SELECT COUNT(*) AS n FROM dependentes WHERE funcionario_id = ?', id).n);
  if (n > 0) throw new HttpError(409, `Não é possível excluir: o funcionário possui ${n} dependente(s) cadastrado(s). Remova os dependentes antes.`, { dependentes: n });
  run("UPDATE funcionarios SET excluido_em = datetime('now','localtime'), atualizado_em = datetime('now','localtime') WHERE id = ?", id);
  res.json({ mensagem: 'Funcionário enviado para a lixeira (soft delete).', id });
}));
app.post('/api/v1/funcionarios/:id/restaurar', auth(W), h((req, res) => {
  const id = Number(req.params.id);
  if (!one('SELECT id FROM funcionarios WHERE id = ?', id)) throw new HttpError(404, 'Funcionário não encontrado.');
  run("UPDATE funcionarios SET excluido_em = NULL, atualizado_em = datetime('now','localtime') WHERE id = ?", id);
  res.json({ mensagem: 'Funcionário restaurado com sucesso.', funcionario: buscarFuncionario(id, true) });
}));

app.get('/api/v1/funcionarios/:id/dependentes', auth(), h((req, res) => {
  const fid = Number(req.params.id);
  if (!buscarFuncionario(fid)) throw new HttpError(404, 'Funcionário não encontrado.');
  res.json({ dados: all('SELECT * FROM dependentes WHERE funcionario_id = ? ORDER BY data_nascimento, nome', fid).map(mapDep) });
}));
app.post('/api/v1/funcionarios/:id/dependentes', auth(W), h((req, res) => {
  const fid = Number(req.params.id);
  const f = one('SELECT id, excluido_em FROM funcionarios WHERE id = ?', fid);
  if (!f) throw new HttpError(404, 'Funcionário não encontrado.');
  if (f.excluido_em !== null) throw new HttpError(409, 'Funcionário está na lixeira.');
  const [d, erros] = validarDependente(req.body || {});
  if (Object.keys(erros).length) bad(erros);
  const info = run('INSERT INTO dependentes(funcionario_id, nome, data_nascimento, parentesco, cpf, deficiente, estudante) VALUES (?,?,?,?,?,?,?)',
    fid, d.nome, d.data_nascimento, d.parentesco, d.cpf, d.deficiente, d.estudante);
  const dep = one('SELECT * FROM dependentes WHERE id = ?', Number(info.lastInsertRowid));
  res.status(201).json({ dependente: mapDep(dep), mensagem: 'Dependente cadastrado com sucesso.' });
}));
app.put('/api/v1/dependentes/:id', auth(W), h((req, res) => {
  const id = Number(req.params.id);
  if (!one('SELECT id FROM dependentes WHERE id = ?', id)) throw new HttpError(404, 'Dependente não encontrado.');
  const [d, erros] = validarDependente(req.body || {}, id);
  if (Object.keys(erros).length) bad(erros);
  run('UPDATE dependentes SET nome=?, data_nascimento=?, parentesco=?, cpf=?, deficiente=?, estudante=? WHERE id=?',
    d.nome, d.data_nascimento, d.parentesco, d.cpf, d.deficiente, d.estudante, id);
  res.json({ dependente: mapDep(one('SELECT * FROM dependentes WHERE id = ?', id)), mensagem: 'Dependente atualizado com sucesso.' });
}));
app.delete('/api/v1/dependentes/:id', auth(W), h((req, res) => {
  const id = Number(req.params.id);
  if (!one('SELECT id FROM dependentes WHERE id = ?', id)) throw new HttpError(404, 'Dependente não encontrado.');
  run('DELETE FROM dependentes WHERE id = ?', id);
  res.json({ mensagem: 'Dependente removido com sucesso.', id });
}));

app.get('/api/v1/dashboard', auth(), h((req, res) => {
  const t = one(`SELECT COUNT(*) AS total_funcionarios,
      SUM(CASE WHEN status='ATIVO' THEN 1 ELSE 0 END) AS ativos, SUM(CASE WHEN status='FERIAS' THEN 1 ELSE 0 END) AS ferias,
      SUM(CASE WHEN status='AFASTADO' THEN 1 ELSE 0 END) AS afastados, SUM(CASE WHEN status='DESLIGADO' THEN 1 ELSE 0 END) AS desligados,
      ROUND(AVG(idade), 1) AS idade_media, ROUND(AVG(salario), 2) AS salario_medio
    FROM vw_funcionarios_completo WHERE excluido_em IS NULL`);
  const dep = Number(one('SELECT COUNT(*) AS n FROM dependentes d JOIN funcionarios f ON f.id = d.funcionario_id WHERE f.excluido_em IS NULL').n);
  const excluidos = Number(one('SELECT COUNT(*) AS n FROM funcionarios WHERE excluido_em IS NOT NULL').n);
  const aniv = all('SELECT id, nome, dia, departamento_nome, data_nascimento FROM vw_aniversariantes_mes ORDER BY dia').map((r) => ({ ...r, id: Number(r.id), dia: Number(r.dia) }));
  const porDepto = all('SELECT departamento_id, departamento, sigla, quantidade, salario_medio FROM vw_headcount_departamento ORDER BY quantidade DESC, departamento')
    .map((r) => ({ ...r, departamento_id: Number(r.departamento_id), quantidade: Number(r.quantidade), salario_medio: Number(r.salario_medio) }));
  const porCargo = all(`SELECT c.titulo AS cargo, COUNT(f.id) AS quantidade FROM cargos c
      LEFT JOIN funcionarios f ON f.cargo_id = c.id AND f.excluido_em IS NULL GROUP BY c.id, c.titulo ORDER BY quantidade DESC, cargo`)
    .map((r) => ({ cargo: r.cargo, quantidade: Number(r.quantidade) }));
  const porStatus = all("SELECT status, COUNT(*) AS quantidade FROM funcionarios WHERE excluido_em IS NULL GROUP BY status ORDER BY quantidade DESC")
    .map((r) => ({ status: r.status, quantidade: Number(r.quantidade) }));
  const porFaixa = all('SELECT faixa, quantidade FROM vw_faixa_etaria ORDER BY faixa').map((r) => ({ faixa: r.faixa, quantidade: Number(r.quantidade) }));
  const adm = all("SELECT strftime('%Y-%m', data_admissao) AS mes, COUNT(*) AS quantidade FROM funcionarios WHERE excluido_em IS NULL GROUP BY mes ORDER BY mes")
    .map((r) => ({ mes: r.mes, quantidade: Number(r.quantidade) })).slice(-12);
  res.json({
    total_funcionarios: Number(t.total_funcionarios), ativos: Number(t.ativos), ferias: Number(t.ferias), afastados: Number(t.afastados),
    desligados: Number(t.desligados), excluidos, total_dependentes: dep, idade_media: Number(t.idade_media), salario_medio: Number(t.salario_medio),
    aniversariantes_mes: aniv, por_departamento: porDepto, por_cargo: porCargo, por_status: porStatus, por_faixa_etaria: porFaixa, admissoes_por_mes: adm,
  });
}));

app.get('/api/v1/auditoria', auth(W), h((req, res) => {
  const where = []; const p = [];
  if (req.query.tabela) { where.push('tabela = ?'); p.push(String(req.query.tabela)); }
  if (req.query.registro_id) { where.push('registro_id = ?'); p.push(Number(req.query.registro_id)); }
  const limite = Math.max(1, Math.min(200, Number(req.query.limite) || 30));
  const rows = all(`SELECT * FROM auditoria ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ${limite}`, ...p)
    .map((r) => ({ ...r, id: Number(r.id), registro_id: r.registro_id === null ? null : Number(r.registro_id), dados_anteriores: r.dados_anteriores ? JSON.parse(r.dados_anteriores) : null, dados_novos: r.dados_novos ? JSON.parse(r.dados_novos) : null }));
  res.json({ dados: rows });
}));

app.use((req, res) => res.status(404).json({ erro: `Rota não encontrada: ${req.method} /api/v1${req.path.replace(/^\/api\/v1/, '')}` }));
app.use((err, req, res, next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ erro: err.message, ...err.extra });
  console.error('[node api]', err);
  res.status(500).json({ erro: 'Erro interno: ' + err.message });
});

app.listen(PORT, '127.0.0.1', () => console.log(`[node] funcionarios-lab API on http://127.0.0.1:${PORT}/api/v1  db=${DB_PATH}`));
