-- =====================================================================
-- funcionarios-lab | schema SQLite (banco compartilhado por todas as stacks)
-- Convenções: datas em texto ISO (YYYY-MM-DD / YYYY-MM-DD HH:MM:SS),
-- booleanos como INTEGER 0/1, valores monetários em REAL.
-- =====================================================================
PRAGMA foreign_keys = ON;

DROP VIEW IF EXISTS vw_funcionarios_completo;
DROP VIEW IF EXISTS vw_headcount_departamento;
DROP VIEW IF EXISTS vw_aniversariantes_mes;
DROP VIEW IF EXISTS vw_faixa_etaria;
DROP TABLE IF EXISTS auditoria;
DROP TABLE IF EXISTS dependentes;
DROP TABLE IF EXISTS funcionarios;
DROP TABLE IF EXISTS cargos;
DROP TABLE IF EXISTS departamentos;
DROP TABLE IF EXISTS usuarios;

CREATE TABLE departamentos (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  nome          TEXT NOT NULL UNIQUE,
  sigla         TEXT NOT NULL UNIQUE,
  centro_custo  TEXT,
  ativo         INTEGER NOT NULL DEFAULT 1,
  criado_em     TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE cargos (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  titulo            TEXT NOT NULL,
  nivel             TEXT NOT NULL CHECK (nivel IN ('JUNIOR','PLENO','SENIOR','ESPECIALISTA','GESTOR')),
  salario_base_min  REAL NOT NULL DEFAULT 0,
  salario_base_max  REAL,
  departamento_id   INTEGER REFERENCES departamentos(id),
  ativo             INTEGER NOT NULL DEFAULT 1,
  criado_em         TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE funcionarios (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  matricula        TEXT NOT NULL UNIQUE,
  nome             TEXT NOT NULL,
  cpf              TEXT NOT NULL UNIQUE,
  data_nascimento  TEXT NOT NULL,
  email            TEXT NOT NULL UNIQUE,
  telefone         TEXT,
  celular          TEXT,
  cep              TEXT,
  logradouro       TEXT,
  numero           TEXT,
  complemento      TEXT,
  bairro           TEXT,
  cidade           TEXT,
  uf               TEXT,
  departamento_id  INTEGER NOT NULL REFERENCES departamentos(id),
  cargo_id         INTEGER NOT NULL REFERENCES cargos(id),
  salario          REAL NOT NULL DEFAULT 0,
  data_admissao    TEXT NOT NULL,
  data_demissao    TEXT,
  status           TEXT NOT NULL DEFAULT 'ATIVO' CHECK (status IN ('ATIVO','FERIAS','AFASTADO','DESLIGADO')),
  observacoes      TEXT,
  criado_em        TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  atualizado_em    TEXT,
  excluido_em      TEXT
);
CREATE INDEX idx_funcionarios_nome ON funcionarios(nome);
CREATE INDEX idx_funcionarios_depto ON funcionarios(departamento_id);
CREATE INDEX idx_funcionarios_cargo ON funcionarios(cargo_id);
CREATE INDEX idx_funcionarios_status ON funcionarios(status);

CREATE TABLE dependentes (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  funcionario_id   INTEGER NOT NULL REFERENCES funcionarios(id) ON DELETE CASCADE,
  nome             TEXT NOT NULL,
  data_nascimento  TEXT NOT NULL,
  parentesco       TEXT NOT NULL CHECK (parentesco IN ('FILHO','FILHA','CONJUGE','COMPANHEIRO','ENTEADO','ENTEADA','PAI','MAE','OUTRO')),
  cpf              TEXT,
  deficiente       INTEGER NOT NULL DEFAULT 0,
  estudante        INTEGER NOT NULL DEFAULT 0,
  criado_em        TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX idx_dependentes_func ON dependentes(funcionario_id);

CREATE TABLE usuarios (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  nome        TEXT NOT NULL,
  email       TEXT NOT NULL UNIQUE,
  senha_hash  TEXT NOT NULL,
  papel       TEXT NOT NULL CHECK (papel IN ('ADMIN','RH','LEITOR')),
  ativo       INTEGER NOT NULL DEFAULT 1,
  criado_em   TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE auditoria (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  tabela            TEXT NOT NULL,
  registro_id       INTEGER,
  acao              TEXT NOT NULL,
  dados_anteriores  TEXT,
  dados_novos       TEXT,
  usuario           TEXT NOT NULL DEFAULT 'sistema',
  criado_em         TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX idx_auditoria_tabela ON auditoria(tabela, registro_id);

-- ---------------------------------------------------------------------
-- Triggers de auditoria (funcionam para QUALQUER stack que use o banco)
-- ---------------------------------------------------------------------
CREATE TRIGGER trg_funcionarios_ai AFTER INSERT ON funcionarios BEGIN
  INSERT INTO auditoria(tabela, registro_id, acao, dados_novos)
  VALUES ('funcionarios', NEW.id, 'INSERT', json_object(
    'matricula', NEW.matricula, 'nome', NEW.nome, 'cpf', NEW.cpf, 'email', NEW.email,
    'status', NEW.status, 'salario', NEW.salario, 'departamento_id', NEW.departamento_id, 'cargo_id', NEW.cargo_id));
END;

CREATE TRIGGER trg_funcionarios_au AFTER UPDATE ON funcionarios BEGIN
  INSERT INTO auditoria(tabela, registro_id, acao, dados_anteriores, dados_novos)
  VALUES ('funcionarios', NEW.id, 'UPDATE',
    json_object('nome', OLD.nome, 'email', OLD.email, 'status', OLD.status, 'salario', OLD.salario,
                'departamento_id', OLD.departamento_id, 'cargo_id', OLD.cargo_id, 'excluido_em', OLD.excluido_em),
    json_object('nome', NEW.nome, 'email', NEW.email, 'status', NEW.status, 'salario', NEW.salario,
                'departamento_id', NEW.departamento_id, 'cargo_id', NEW.cargo_id, 'excluido_em', NEW.excluido_em));
END;

CREATE TRIGGER trg_funcionarios_ad AFTER DELETE ON funcionarios BEGIN
  INSERT INTO auditoria(tabela, registro_id, acao, dados_anteriores)
  VALUES ('funcionarios', OLD.id, 'DELETE', json_object('matricula', OLD.matricula, 'nome', OLD.nome, 'cpf', OLD.cpf, 'email', OLD.email));
END;

CREATE TRIGGER trg_dependentes_ai AFTER INSERT ON dependentes BEGIN
  INSERT INTO auditoria(tabela, registro_id, acao, dados_novos)
  VALUES ('dependentes', NEW.id, 'INSERT', json_object('funcionario_id', NEW.funcionario_id, 'nome', NEW.nome, 'parentesco', NEW.parentesco, 'data_nascimento', NEW.data_nascimento));
END;

CREATE TRIGGER trg_dependentes_au AFTER UPDATE ON dependentes BEGIN
  INSERT INTO auditoria(tabela, registro_id, acao, dados_anteriores, dados_novos)
  VALUES ('dependentes', NEW.id, 'UPDATE',
    json_object('nome', OLD.nome, 'parentesco', OLD.parentesco, 'data_nascimento', OLD.data_nascimento),
    json_object('nome', NEW.nome, 'parentesco', NEW.parentesco, 'data_nascimento', NEW.data_nascimento));
END;

CREATE TRIGGER trg_dependentes_ad AFTER DELETE ON dependentes BEGIN
  INSERT INTO auditoria(tabela, registro_id, acao, dados_anteriores)
  VALUES ('dependentes', OLD.id, 'DELETE', json_object('funcionario_id', OLD.funcionario_id, 'nome', OLD.nome, 'parentesco', OLD.parentesco));
END;

-- ---------------------------------------------------------------------
-- Views de relatório
-- ---------------------------------------------------------------------
CREATE VIEW vw_funcionarios_completo AS
SELECT f.id, f.matricula, f.nome, f.cpf, f.data_nascimento, f.email, f.telefone, f.celular,
       f.cep, f.logradouro, f.numero, f.complemento, f.bairro, f.cidade, f.uf,
       f.departamento_id, f.cargo_id, f.salario, f.data_admissao, f.data_demissao,
       f.status, f.observacoes, f.criado_em, f.atualizado_em, f.excluido_em,
       d.nome AS departamento_nome, d.sigla AS departamento_sigla,
       c.titulo AS cargo_titulo, c.nivel AS cargo_nivel,
       CAST((julianday('now') - julianday(f.data_nascimento)) / 365.25 AS INTEGER) AS idade,
       (SELECT COUNT(*) FROM dependentes dep WHERE dep.funcionario_id = f.id) AS total_dependentes
FROM funcionarios f
JOIN departamentos d ON d.id = f.departamento_id
JOIN cargos c ON c.id = f.cargo_id;

CREATE VIEW vw_headcount_departamento AS
SELECT d.id AS departamento_id, d.nome AS departamento, d.sigla,
       COUNT(f.id) AS quantidade,
       ROUND(AVG(f.salario), 2) AS salario_medio
FROM departamentos d
LEFT JOIN funcionarios f ON f.departamento_id = d.id AND f.excluido_em IS NULL
GROUP BY d.id, d.nome, d.sigla;

CREATE VIEW vw_aniversariantes_mes AS
SELECT f.id, f.nome, f.email, f.data_nascimento, f.departamento_id, d.nome AS departamento_nome,
       CAST(strftime('%m', f.data_nascimento) AS INTEGER) AS mes,
       CAST(strftime('%d', f.data_nascimento) AS INTEGER) AS dia
FROM funcionarios f
JOIN departamentos d ON d.id = f.departamento_id
WHERE f.excluido_em IS NULL AND f.status <> 'DESLIGADO'
  AND CAST(strftime('%m', f.data_nascimento) AS INTEGER) = CAST(strftime('%m', 'now', 'localtime') AS INTEGER);

CREATE VIEW vw_faixa_etaria AS
SELECT CASE
         WHEN idade < 25 THEN '18-24'
         WHEN idade < 35 THEN '25-34'
         WHEN idade < 45 THEN '35-44'
         WHEN idade < 55 THEN '45-54'
         ELSE '55+'
       END AS faixa,
       COUNT(*) AS quantidade
FROM (SELECT CAST((julianday('now') - julianday(data_nascimento)) / 365.25 AS INTEGER) AS idade
      FROM funcionarios WHERE excluido_em IS NULL)
GROUP BY 1;
