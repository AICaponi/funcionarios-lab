-- =====================================================================
-- funcionarios-lab | DDL MySQL 8 (para rodar no Laragon/XAMPP da VM)
-- Mesma modelagem lógica do spec/schema.sqlite.sql.
-- Uso: mysql -u root < spec/schema_mysql.sql
-- =====================================================================
CREATE DATABASE IF NOT EXISTS funcionarios_lab CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE funcionarios_lab;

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
  id           INT AUTO_INCREMENT PRIMARY KEY,
  nome         VARCHAR(120) NOT NULL UNIQUE,
  sigla        VARCHAR(10)  NOT NULL UNIQUE,
  centro_custo VARCHAR(30)  NULL,
  ativo        TINYINT(1)   NOT NULL DEFAULT 1,
  criado_em    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE cargos (
  id               INT AUTO_INCREMENT PRIMARY KEY,
  titulo           VARCHAR(120) NOT NULL,
  nivel            ENUM('JUNIOR','PLENO','SENIOR','ESPECIALISTA','GESTOR') NOT NULL,
  salario_base_min DECIMAL(12,2) NOT NULL DEFAULT 0,
  salario_base_max DECIMAL(12,2) NULL,
  departamento_id  INT NULL,
  ativo            TINYINT(1) NOT NULL DEFAULT 1,
  criado_em        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_cargos_depto FOREIGN KEY (departamento_id) REFERENCES departamentos(id)
) ENGINE=InnoDB;

CREATE TABLE funcionarios (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  matricula       VARCHAR(10)  NOT NULL UNIQUE,
  nome            VARCHAR(160) NOT NULL,
  cpf             CHAR(11)     NOT NULL UNIQUE,
  data_nascimento DATE         NOT NULL,
  email           VARCHAR(160) NOT NULL UNIQUE,
  telefone        VARCHAR(30)  NULL,
  celular         VARCHAR(30)  NULL,
  cep             CHAR(8)      NULL,
  logradouro      VARCHAR(160) NULL,
  numero          VARCHAR(20)  NULL,
  complemento     VARCHAR(80)  NULL,
  bairro          VARCHAR(80)  NULL,
  cidade          VARCHAR(80)  NULL,
  uf              CHAR(2)      NULL,
  departamento_id INT NOT NULL,
  cargo_id        INT NOT NULL,
  salario         DECIMAL(12,2) NOT NULL DEFAULT 0,
  data_admissao   DATE NOT NULL,
  data_demissao   DATE NULL,
  status          ENUM('ATIVO','FERIAS','AFASTADO','DESLIGADO') NOT NULL DEFAULT 'ATIVO',
  observacoes     VARCHAR(1000) NULL,
  criado_em       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em   DATETIME NULL,
  excluido_em     DATETIME NULL,
  INDEX idx_func_nome (nome),
  INDEX idx_func_depto (departamento_id),
  INDEX idx_func_cargo (cargo_id),
  INDEX idx_func_status (status),
  CONSTRAINT fk_func_depto FOREIGN KEY (departamento_id) REFERENCES departamentos(id),
  CONSTRAINT fk_func_cargo FOREIGN KEY (cargo_id) REFERENCES cargos(id)
) ENGINE=InnoDB;

CREATE TABLE dependentes (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  funcionario_id  INT NOT NULL,
  nome            VARCHAR(160) NOT NULL,
  data_nascimento DATE NOT NULL,
  parentesco      ENUM('FILHO','FILHA','CONJUGE','COMPANHEIRO','ENTEADO','ENTEADA','PAI','MAE','OUTRO') NOT NULL,
  cpf             CHAR(11) NULL,
  deficiente      TINYINT(1) NOT NULL DEFAULT 0,
  estudante       TINYINT(1) NOT NULL DEFAULT 0,
  criado_em       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_dep_func (funcionario_id),
  CONSTRAINT fk_dep_func FOREIGN KEY (funcionario_id) REFERENCES funcionarios(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE usuarios (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  nome       VARCHAR(120) NOT NULL,
  email      VARCHAR(160) NOT NULL UNIQUE,
  senha_hash VARCHAR(255) NOT NULL,
  papel      ENUM('ADMIN','RH','LEITOR') NOT NULL,
  ativo      TINYINT(1) NOT NULL DEFAULT 1,
  criado_em  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE auditoria (
  id               BIGINT AUTO_INCREMENT PRIMARY KEY,
  tabela           VARCHAR(40) NOT NULL,
  registro_id      INT NULL,
  acao             VARCHAR(10) NOT NULL,
  dados_anteriores JSON NULL,
  dados_novos      JSON NULL,
  usuario          VARCHAR(120) NOT NULL DEFAULT 'sistema',
  criado_em        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_aud_tabela (tabela, registro_id)
) ENGINE=InnoDB;

-- Triggers de auditoria (MySQL 8: JSON_OBJECT nativo)
DELIMITER $$
CREATE TRIGGER trg_funcionarios_ai AFTER INSERT ON funcionarios FOR EACH ROW
BEGIN
  INSERT INTO auditoria(tabela, registro_id, acao, dados_novos)
  VALUES ('funcionarios', NEW.id, 'INSERT', JSON_OBJECT('matricula', NEW.matricula, 'nome', NEW.nome, 'cpf', NEW.cpf, 'email', NEW.email, 'status', NEW.status, 'salario', NEW.salario));
END$$
CREATE TRIGGER trg_funcionarios_au AFTER UPDATE ON funcionarios FOR EACH ROW
BEGIN
  INSERT INTO auditoria(tabela, registro_id, acao, dados_anteriores, dados_novos)
  VALUES ('funcionarios', NEW.id, 'UPDATE',
          JSON_OBJECT('nome', OLD.nome, 'email', OLD.email, 'status', OLD.status, 'salario', OLD.salario, 'excluido_em', OLD.excluido_em),
          JSON_OBJECT('nome', NEW.nome, 'email', NEW.email, 'status', NEW.status, 'salario', NEW.salario, 'excluido_em', NEW.excluido_em));
END$$
CREATE TRIGGER trg_funcionarios_ad AFTER DELETE ON funcionarios FOR EACH ROW
BEGIN
  INSERT INTO auditoria(tabela, registro_id, acao, dados_anteriores)
  VALUES ('funcionarios', OLD.id, 'DELETE', JSON_OBJECT('matricula', OLD.matricula, 'nome', OLD.nome, 'cpf', OLD.cpf));
END$$
CREATE TRIGGER trg_dependentes_ai AFTER INSERT ON dependentes FOR EACH ROW
BEGIN
  INSERT INTO auditoria(tabela, registro_id, acao, dados_novos)
  VALUES ('dependentes', NEW.id, 'INSERT', JSON_OBJECT('funcionario_id', NEW.funcionario_id, 'nome', NEW.nome, 'parentesco', NEW.parentesco));
END$$
CREATE TRIGGER trg_dependentes_ad AFTER DELETE ON dependentes FOR EACH ROW
BEGIN
  INSERT INTO auditoria(tabela, registro_id, acao, dados_anteriores)
  VALUES ('dependentes', OLD.id, 'DELETE', JSON_OBJECT('funcionario_id', OLD.funcionario_id, 'nome', OLD.nome, 'parentesco', OLD.parentesco));
END$$
DELIMITER ;

CREATE OR REPLACE VIEW vw_funcionarios_completo AS
SELECT f.*, d.nome AS departamento_nome, d.sigla AS departamento_sigla, c.titulo AS cargo_titulo, c.nivel AS cargo_nivel,
       TIMESTAMPDIFF(YEAR, f.data_nascimento, CURDATE()) AS idade,
       (SELECT COUNT(*) FROM dependentes dep WHERE dep.funcionario_id = f.id) AS total_dependentes
FROM funcionarios f
JOIN departamentos d ON d.id = f.departamento_id
JOIN cargos c ON c.id = f.cargo_id;

CREATE OR REPLACE VIEW vw_headcount_departamento AS
SELECT d.id AS departamento_id, d.nome AS departamento, d.sigla, COUNT(f.id) AS quantidade, ROUND(AVG(f.salario), 2) AS salario_medio
FROM departamentos d
LEFT JOIN funcionarios f ON f.departamento_id = d.id AND f.excluido_em IS NULL
GROUP BY d.id, d.nome, d.sigla;

CREATE OR REPLACE VIEW vw_aniversariantes_mes AS
SELECT f.id, f.nome, f.email, f.data_nascimento, f.departamento_id, d.nome AS departamento_nome,
       MONTH(f.data_nascimento) AS mes, DAY(f.data_nascimento) AS dia
FROM funcionarios f JOIN departamentos d ON d.id = f.departamento_id
WHERE f.excluido_em IS NULL AND f.status <> 'DESLIGADO' AND MONTH(f.data_nascimento) = MONTH(CURDATE());
