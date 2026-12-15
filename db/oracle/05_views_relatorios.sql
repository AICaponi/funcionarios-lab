-- =====================================================================
-- funcionarios-lab | Oracle — views de relatório (espelham o schema SQLite)
-- =====================================================================
CREATE OR REPLACE VIEW vw_funcionarios_completo AS
SELECT f.id, f.matricula, f.nome, f.cpf, f.data_nascimento, f.email, f.telefone, f.celular,
       f.cep, f.logradouro, f.numero, f.complemento, f.bairro, f.cidade, f.uf,
       f.departamento_id, f.cargo_id, f.salario, f.data_admissao, f.data_demissao,
       f.status, f.observacoes, f.criado_em, f.atualizado_em, f.excluido_em,
       d.nome AS departamento_nome, d.sigla AS departamento_sigla,
       c.titulo AS cargo_titulo, c.nivel AS cargo_nivel,
       TRUNC(MONTHS_BETWEEN(TRUNC(SYSDATE), f.data_nascimento) / 12) AS idade,
       (SELECT COUNT(*) FROM dependentes dep WHERE dep.funcionario_id = f.id) AS total_dependentes
FROM funcionarios f
JOIN departamentos d ON d.id = f.departamento_id
JOIN cargos c ON c.id = f.cargo_id;

CREATE OR REPLACE VIEW vw_headcount_departamento AS
SELECT d.id AS departamento_id, d.nome AS departamento, d.sigla,
       COUNT(f.id) AS quantidade, ROUND(AVG(f.salario), 2) AS salario_medio
FROM departamentos d
LEFT JOIN funcionarios f ON f.departamento_id = d.id AND f.excluido_em IS NULL
GROUP BY d.id, d.nome, d.sigla;

CREATE OR REPLACE VIEW vw_aniversariantes_mes AS
SELECT f.id, f.nome, f.email, f.data_nascimento, f.departamento_id, d.nome AS departamento_nome,
       TO_NUMBER(TO_CHAR(f.data_nascimento, 'MM')) AS mes,
       TO_NUMBER(TO_CHAR(f.data_nascimento, 'DD')) AS dia
FROM funcionarios f
JOIN departamentos d ON d.id = f.departamento_id
WHERE f.excluido_em IS NULL AND f.status <> 'DESLIGADO'
  AND TO_CHAR(f.data_nascimento, 'MM') = TO_CHAR(SYSDATE, 'MM');

CREATE OR REPLACE VIEW vw_faixa_etaria AS
SELECT faixa, COUNT(*) AS quantidade
FROM (
  SELECT CASE
           WHEN idade < 25 THEN '18-24'
           WHEN idade < 35 THEN '25-34'
           WHEN idade < 45 THEN '35-44'
           WHEN idade < 55 THEN '45-54'
           ELSE '55+'
         END AS faixa
  FROM vw_funcionarios_completo
  WHERE excluido_em IS NULL
)
GROUP BY faixa;
