-- =====================================================================
-- funcionarios-lab | Oracle — carga inicial (dados fictícios / LGPD)
-- Senhas com o MESMO hash PBKDF2 do seed SQLite (login idêntico em qualquer stack).
--   admin@empresa.local  / Admin@123   (ADMIN)
--   rh@empresa.local     / Rh@12345    (RH)
--   leitor@empresa.local / Leitor@123  (LEITOR)
-- =====================================================================
INSERT INTO departamentos (nome, sigla, centro_custo) VALUES ('Tecnologia', 'TEC', 'CC-1001');
INSERT INTO departamentos (nome, sigla, centro_custo) VALUES ('Recursos Humanos', 'RH', 'CC-1002');
INSERT INTO departamentos (nome, sigla, centro_custo) VALUES ('Financeiro', 'FIN', 'CC-1003');
INSERT INTO departamentos (nome, sigla, centro_custo) VALUES ('Comercial', 'COM', 'CC-1004');
INSERT INTO departamentos (nome, sigla, centro_custo) VALUES ('Operações', 'OPS', 'CC-1005');
INSERT INTO departamentos (nome, sigla, centro_custo) VALUES ('Jurídico', 'JUR', 'CC-1006');

INSERT INTO cargos (titulo, nivel, salario_base_min, salario_base_max, departamento_id)
  SELECT 'Desenvolvedor Júnior', 'JUNIOR', 3500, 5500, id FROM departamentos WHERE sigla = 'TEC';
INSERT INTO cargos (titulo, nivel, salario_base_min, salario_base_max, departamento_id)
  SELECT 'Desenvolvedor Pleno', 'PLENO', 5500, 8500, id FROM departamentos WHERE sigla = 'TEC';
INSERT INTO cargos (titulo, nivel, salario_base_min, salario_base_max, departamento_id)
  SELECT 'Desenvolvedor Sênior', 'SENIOR', 8500, 13000, id FROM departamentos WHERE sigla = 'TEC';
INSERT INTO cargos (titulo, nivel, salario_base_min, salario_base_max, departamento_id)
  SELECT 'Analista de RH', 'PLENO', 3800, 6200, id FROM departamentos WHERE sigla = 'RH';
INSERT INTO cargos (titulo, nivel, salario_base_min, salario_base_max, departamento_id)
  SELECT 'Analista Financeiro', 'PLENO', 4000, 6500, id FROM departamentos WHERE sigla = 'FIN';
INSERT INTO cargos (titulo, nivel, salario_base_min, salario_base_max, departamento_id)
  SELECT 'Executivo de Vendas', 'PLENO', 3500, 7000, id FROM departamentos WHERE sigla = 'COM';
INSERT INTO cargos (titulo, nivel, salario_base_min, salario_base_max, departamento_id)
  SELECT 'Analista de Operações', 'JUNIOR', 3000, 4500, id FROM departamentos WHERE sigla = 'OPS';
INSERT INTO cargos (titulo, nivel, salario_base_min, salario_base_max, departamento_id)
  SELECT 'Advogado', 'SENIOR', 8000, 12000, id FROM departamentos WHERE sigla = 'JUR';
COMMIT;

INSERT INTO usuarios (nome, email, senha_hash, papel) VALUES ('Administrador', 'admin@empresa.local',
  'pbkdf2_sha256$120000$4010bf8298802813b581354e2fa6bd26$94711c8e1166bd3384756d7143a7ae8401ce9fc12ffe20c98cf61566ef8b526f', 'ADMIN');
INSERT INTO usuarios (nome, email, senha_hash, papel) VALUES ('Analista de RH', 'rh@empresa.local',
  'pbkdf2_sha256$120000$3450ecd7353accdf4366916eea7011ce$189549914faf3cee3792cc24bc7fd240daca7c8b2934b6035992f9779c82c787', 'RH');
INSERT INTO usuarios (nome, email, senha_hash, papel) VALUES ('Consulta', 'leitor@empresa.local',
  'pbkdf2_sha256$120000$5b7c4de5ecaf3ef2f76f2b49cc7d7ee5$885a61183cbff678288e8ae3fa8af5ad3d7028e21214245a8f91c871020ccde5', 'LEITOR');
COMMIT;

-- Funcionários de exemplo criados via package (regras de negócio + auditoria)
DECLARE
  v_id NUMBER; v_dep NUMBER;
  v_tec NUMBER; v_com NUMBER; v_fin NUMBER; v_rh NUMBER;
  v_c1 NUMBER; v_c2 NUMBER; v_c3 NUMBER; v_c4 NUMBER; v_c5 NUMBER;
BEGIN
  SELECT id INTO v_tec FROM departamentos WHERE sigla = 'TEC';
  SELECT id INTO v_com FROM departamentos WHERE sigla = 'COM';
  SELECT id INTO v_fin FROM departamentos WHERE sigla = 'FIN';
  SELECT id INTO v_rh  FROM departamentos WHERE sigla = 'RH';
  SELECT id INTO v_c1 FROM cargos WHERE titulo = 'Desenvolvedor Sênior' AND departamento_id = v_tec;
  SELECT id INTO v_c2 FROM cargos WHERE titulo = 'Executivo de Vendas' AND departamento_id = v_com;
  SELECT id INTO v_c3 FROM cargos WHERE titulo = 'Desenvolvedor Júnior' AND departamento_id = v_tec;
  SELECT id INTO v_c4 FROM cargos WHERE titulo = 'Analista Financeiro' AND departamento_id = v_fin;
  SELECT id INTO v_c5 FROM cargos WHERE titulo = 'Analista de RH' AND departamento_id = v_rh;

  pkg_contexto.usuario_atual := 'admin@empresa.local';

  pkg_funcionario.inserir('Ana Beatriz Souza', '52998224725', DATE '1991-04-12', 'ana.souza@empresa.local',
    v_tec, v_c1, 11500, DATE '2023-02-01', 'ATIVO', 'Exemplo Oracle 1', v_id);
  pkg_dependente.inserir(v_id, 'Lucas Souza', DATE '2016-08-20', 'FILHO', NULL, 0, 1, v_dep);

  pkg_funcionario.inserir('Bruno Carvalho Lima', '11144477735', DATE '1985-11-03', 'bruno.lima@empresa.local',
    v_com, v_c2, 6200, DATE '2021-06-14', 'ATIVO', 'Exemplo Oracle 2', v_id);
  pkg_dependente.inserir(v_id, 'Carla Lima', DATE '1987-02-10', 'CONJUGE', NULL, 0, 0, v_dep);

  pkg_funcionario.inserir('Mariana Alves Pereira', '12345678909', DATE '1998-07-30', 'mariana.pereira@empresa.local',
    v_tec, v_c3, 4200, DATE '2025-01-10', 'FERIAS', 'Exemplo Oracle 3', v_id);

  pkg_funcionario.inserir('Diego Fernandes Rocha', '93541134780', DATE '1979-01-22', 'diego.rocha@empresa.local',
    v_fin, v_c4, 5800, DATE '2020-09-01', 'ATIVO', 'Exemplo Oracle 4', v_id);

  pkg_funcionario.inserir('Patrícia Gomes Ramos', '27763661802', DATE '1994-12-05', 'patricia.ramos@empresa.local',
    v_rh, v_c5, 4900, DATE '2024-03-18', 'AFASTADO', 'Exemplo Oracle 5', v_id);

  COMMIT;
  DBMS_OUTPUT.PUT_LINE('Seed Oracle concluído: 5 funcionários + 2 dependentes. Último id=' || v_id);
END;
/
