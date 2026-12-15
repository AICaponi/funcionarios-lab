-- =====================================================================
-- funcionarios-lab | Oracle 19c+/23ai (XE/Free) — DDL
-- Estrutura espelha spec/schema.sqlite.sql (mesmo domínio, mesmas regras).
-- Execução (SQL*Plus / SQLcl / SQL Developer), nesta ordem:
--   01_schema.sql, 04_triggers_auditoria.sql (pkg_contexto + triggers),
--   02_pkg_funcionario.sql, 03_pkg_dependente.sql, 05_views_relatorios.sql,
--   06_seed.sql, 07_testes_plsql.sql
-- =====================================================================
DROP TABLE auditoria CASCADE CONSTRAINTS;
DROP TABLE dependentes CASCADE CONSTRAINTS;
DROP TABLE funcionarios CASCADE CONSTRAINTS;
DROP TABLE cargos CASCADE CONSTRAINTS;
DROP TABLE departamentos CASCADE CONSTRAINTS;
DROP TABLE usuarios CASCADE CONSTRAINTS;
DROP SEQUENCE seq_departamentos;
DROP SEQUENCE seq_cargos;
DROP SEQUENCE seq_funcionarios;
DROP SEQUENCE seq_dependentes;
DROP SEQUENCE seq_usuarios;
DROP SEQUENCE seq_auditoria;

CREATE SEQUENCE seq_departamentos START WITH 1 INCREMENT BY 1 NOCACHE;
CREATE SEQUENCE seq_cargos       START WITH 1 INCREMENT BY 1 NOCACHE;
CREATE SEQUENCE seq_funcionarios START WITH 1 INCREMENT BY 1 NOCACHE;
CREATE SEQUENCE seq_dependentes  START WITH 1 INCREMENT BY 1 NOCACHE;
CREATE SEQUENCE seq_usuarios     START WITH 1 INCREMENT BY 1 NOCACHE;
CREATE SEQUENCE seq_auditoria    START WITH 1 INCREMENT BY 1 NOCACHE;

CREATE TABLE departamentos (
  id            NUMBER(10)     PRIMARY KEY,
  nome          VARCHAR2(120)  NOT NULL UNIQUE,
  sigla         VARCHAR2(10)   NOT NULL UNIQUE,
  centro_custo  VARCHAR2(30),
  ativo         NUMBER(1)      DEFAULT 1 NOT NULL CHECK (ativo IN (0,1)),
  criado_em     TIMESTAMP      DEFAULT SYSTIMESTAMP NOT NULL
);

CREATE TABLE cargos (
  id                NUMBER(10)     PRIMARY KEY,
  titulo            VARCHAR2(120)  NOT NULL,
  nivel             VARCHAR2(14)   NOT NULL CHECK (nivel IN ('JUNIOR','PLENO','SENIOR','ESPECIALISTA','GESTOR')),
  salario_base_min  NUMBER(12,2)   DEFAULT 0 NOT NULL,
  salario_base_max  NUMBER(12,2),
  departamento_id   NUMBER(10)     REFERENCES departamentos(id),
  ativo             NUMBER(1)      DEFAULT 1 NOT NULL,
  criado_em         TIMESTAMP      DEFAULT SYSTIMESTAMP NOT NULL
);

CREATE TABLE funcionarios (
  id               NUMBER(10)     PRIMARY KEY,
  matricula        VARCHAR2(10)   NOT NULL UNIQUE,
  nome             VARCHAR2(160)  NOT NULL,
  cpf              VARCHAR2(11)   NOT NULL UNIQUE,
  data_nascimento  DATE           NOT NULL,
  email            VARCHAR2(160)  NOT NULL UNIQUE,
  telefone         VARCHAR2(30),
  celular          VARCHAR2(30),
  cep              VARCHAR2(8),
  logradouro       VARCHAR2(160),
  numero           VARCHAR2(20),
  complemento      VARCHAR2(80),
  bairro           VARCHAR2(80),
  cidade           VARCHAR2(80),
  uf               VARCHAR2(2),
  departamento_id  NUMBER(10)     NOT NULL REFERENCES departamentos(id),
  cargo_id         NUMBER(10)     NOT NULL REFERENCES cargos(id),
  salario          NUMBER(12,2)   DEFAULT 0 NOT NULL,
  data_admissao    DATE           NOT NULL,
  data_demissao    DATE,
  status           VARCHAR2(12)   DEFAULT 'ATIVO' NOT NULL CHECK (status IN ('ATIVO','FERIAS','AFASTADO','DESLIGADO')),
  observacoes      VARCHAR2(1000),
  criado_em        TIMESTAMP      DEFAULT SYSTIMESTAMP NOT NULL,
  atualizado_em    TIMESTAMP,
  excluido_em      TIMESTAMP,
  CONSTRAINT ck_func_email_lower CHECK (email = LOWER(email)),
  CONSTRAINT ck_func_salario CHECK (salario >= 0)
);
CREATE INDEX idx_func_nome   ON funcionarios(nome);
CREATE INDEX idx_func_depto  ON funcionarios(departamento_id);
CREATE INDEX idx_func_cargo  ON funcionarios(cargo_id);
CREATE INDEX idx_func_status ON funcionarios(status);

CREATE TABLE dependentes (
  id               NUMBER(10)     PRIMARY KEY,
  funcionario_id   NUMBER(10)     NOT NULL REFERENCES funcionarios(id) ON DELETE CASCADE,
  nome             VARCHAR2(160)  NOT NULL,
  data_nascimento  DATE           NOT NULL,
  parentesco       VARCHAR2(14)   NOT NULL CHECK (parentesco IN ('FILHO','FILHA','CONJUGE','COMPANHEIRO','ENTEADO','ENTEADA','PAI','MAE','OUTRO')),
  cpf              VARCHAR2(11),
  deficiente       NUMBER(1)      DEFAULT 0 NOT NULL CHECK (deficiente IN (0,1)),
  estudante        NUMBER(1)      DEFAULT 0 NOT NULL CHECK (estudante IN (0,1)),
  criado_em        TIMESTAMP      DEFAULT SYSTIMESTAMP NOT NULL
);
CREATE INDEX idx_dep_func ON dependentes(funcionario_id);

CREATE TABLE usuarios (
  id          NUMBER(10)     PRIMARY KEY,
  nome        VARCHAR2(120)  NOT NULL,
  email       VARCHAR2(160)  NOT NULL UNIQUE,
  senha_hash  VARCHAR2(255)  NOT NULL,
  papel       VARCHAR2(10)   NOT NULL CHECK (papel IN ('ADMIN','RH','LEITOR')),
  ativo       NUMBER(1)      DEFAULT 1 NOT NULL,
  criado_em   TIMESTAMP      DEFAULT SYSTIMESTAMP NOT NULL
);

CREATE TABLE auditoria (
  id                NUMBER(19)     PRIMARY KEY,
  tabela            VARCHAR2(40)   NOT NULL,
  registro_id       NUMBER(10),
  acao              VARCHAR2(10)   NOT NULL,
  dados_anteriores  CLOB,
  dados_novos       CLOB,
  usuario           VARCHAR2(120)  DEFAULT 'sistema' NOT NULL,
  criado_em         TIMESTAMP      DEFAULT SYSTIMESTAMP NOT NULL
);
CREATE INDEX idx_aud_tabela ON auditoria(tabela, registro_id);
