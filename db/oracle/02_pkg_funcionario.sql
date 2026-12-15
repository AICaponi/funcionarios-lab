-- =====================================================================
-- funcionarios-lab | Oracle PL/SQL — PKG_FUNCIONARIO
-- Regras de negócio do CRUD de funcionários no banco (a API Java/.NET/PHP
-- pode chamar este package em vez de repetir a lógica na aplicação).
-- =====================================================================
CREATE OR REPLACE PACKAGE pkg_funcionario AS
  e_validacao EXCEPTION;
  PRAGMA EXCEPTION_INIT(e_validacao, -20001);
  e_vinculo   EXCEPTION;
  PRAGMA EXCEPTION_INIT(e_vinculo, -20010);

  FUNCTION cpf_valido(p_cpf VARCHAR2) RETURN BOOLEAN;
  FUNCTION idade_em(p_nascimento DATE) RETURN NUMBER;
  FUNCTION dashboard_json RETURN CLOB;

  PROCEDURE validar(p_id NUMBER, p_nome VARCHAR2, p_cpf VARCHAR2, p_nascimento DATE, p_email VARCHAR2,
                    p_departamento_id NUMBER, p_cargo_id NUMBER, p_salario NUMBER, p_admissao DATE, p_status VARCHAR2);

  PROCEDURE inserir(p_nome VARCHAR2, p_cpf VARCHAR2, p_nascimento DATE, p_email VARCHAR2,
                    p_departamento_id NUMBER, p_cargo_id NUMBER, p_salario NUMBER, p_admissao DATE,
                    p_status VARCHAR2 DEFAULT 'ATIVO', p_observacoes VARCHAR2 DEFAULT NULL,
                    p_id OUT NUMBER);

  PROCEDURE alterar(p_id NUMBER, p_nome VARCHAR2, p_cpf VARCHAR2, p_nascimento DATE, p_email VARCHAR2,
                    p_departamento_id NUMBER, p_cargo_id NUMBER, p_salario NUMBER, p_admissao DATE,
                    p_status VARCHAR2, p_observacoes VARCHAR2 DEFAULT NULL);

  PROCEDURE excluir(p_id NUMBER);     -- soft delete (excluido_em)
  PROCEDURE restaurar(p_id NUMBER);
  FUNCTION  excluir_definitivo(p_id NUMBER) RETURN VARCHAR2; -- hard delete (bloqueado se houver dependentes)

  PROCEDURE listar(p_busca VARCHAR2 DEFAULT NULL, p_departamento_id NUMBER DEFAULT NULL,
                   p_status VARCHAR2 DEFAULT NULL, p_cursor OUT SYS_REFCURSOR);
END pkg_funcionario;
/

CREATE OR REPLACE PACKAGE BODY pkg_funcionario AS

  FUNCTION cpf_valido(p_cpf VARCHAR2) RETURN BOOLEAN IS
    v_cpf VARCHAR2(11) := REGEXP_REPLACE(p_cpf, '[^0-9]', '');
    v_soma NUMBER; v_dv NUMBER;
  BEGIN
    IF LENGTH(v_cpf) <> 11 OR REGEXP_LIKE(v_cpf, '^(\d)\1{10}$') THEN RETURN FALSE; END IF;
    FOR t IN 9..10 LOOP
      v_soma := 0;
      FOR i IN 1..t LOOP
        v_soma := v_soma + TO_NUMBER(SUBSTR(v_cpf, i, 1)) * ((t + 1) - i);
      END LOOP;
      v_dv := MOD(v_soma * 10, 11);
      IF v_dv = 10 THEN v_dv := 0; END IF;
      IF TO_NUMBER(SUBSTR(v_cpf, t + 1, 1)) <> v_dv THEN RETURN FALSE; END IF;
    END LOOP;
    RETURN TRUE;
  END cpf_valido;

  FUNCTION idade_em(p_nascimento DATE) RETURN NUMBER IS
  BEGIN
    RETURN TRUNC(MONTHS_BETWEEN(TRUNC(SYSDATE), p_nascimento) / 12);
  END idade_em;

  PROCEDURE validar(p_id NUMBER, p_nome VARCHAR2, p_cpf VARCHAR2, p_nascimento DATE, p_email VARCHAR2,
                    p_departamento_id NUMBER, p_cargo_id NUMBER, p_salario NUMBER, p_admissao DATE, p_status VARCHAR2) IS
    v_qtd NUMBER; v_depto_cargo NUMBER;
  BEGIN
    IF p_nome IS NULL OR LENGTH(TRIM(p_nome)) < 3 THEN
      RAISE_APPLICATION_ERROR(-20001, 'nome: informe o nome completo (mínimo 3 caracteres).');
    END IF;
    IF NOT cpf_valido(p_cpf) THEN
      RAISE_APPLICATION_ERROR(-20001, 'cpf: CPF inválido.');
    END IF;
    IF p_nascimento IS NULL OR p_nascimento > TRUNC(SYSDATE) THEN
      RAISE_APPLICATION_ERROR(-20001, 'data_nascimento: data de nascimento inválida ou no futuro.');
    END IF;
    IF idade_em(p_nascimento) < 16 OR idade_em(p_nascimento) > 100 THEN
      RAISE_APPLICATION_ERROR(-20001, 'data_nascimento: idade deve estar entre 16 e 100 anos.');
    END IF;
    IF p_email IS NULL OR NOT REGEXP_LIKE(LOWER(p_email), '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') THEN
      RAISE_APPLICATION_ERROR(-20001, 'email: e-mail inválido.');
    END IF;
    IF p_admissao IS NULL OR p_admissao > TRUNC(SYSDATE) THEN
      RAISE_APPLICATION_ERROR(-20001, 'data_admissao: data de admissão inválida ou no futuro.');
    END IF;
    IF p_salario IS NULL OR p_salario < 0 THEN
      RAISE_APPLICATION_ERROR(-20001, 'salario: salário inválido.');
    END IF;
    IF p_status NOT IN ('ATIVO','FERIAS','AFASTADO','DESLIGADO') THEN
      RAISE_APPLICATION_ERROR(-20001, 'status: status inválido.');
    END IF;
    IF p_departamento_id IS NULL THEN
      RAISE_APPLICATION_ERROR(-20001, 'departamento_id: selecione o departamento.');
    ELSE
      SELECT COUNT(*) INTO v_qtd FROM departamentos WHERE id = p_departamento_id;
      IF v_qtd = 0 THEN RAISE_APPLICATION_ERROR(-20001, 'departamento_id: departamento não encontrado.'); END IF;
    END IF;
    SELECT departamento_id INTO v_depto_cargo FROM cargos WHERE id = p_cargo_id;
    IF v_depto_cargo IS NULL THEN
      RAISE_APPLICATION_ERROR(-20001, 'cargo_id: cargo não encontrado.');
    ELSIF v_depto_cargo <> p_departamento_id THEN
      RAISE_APPLICATION_ERROR(-20001, 'cargo_id: o cargo selecionado não pertence ao departamento escolhido.');
    END IF;
  EXCEPTION
    WHEN NO_DATA_FOUND THEN
      RAISE_APPLICATION_ERROR(-20001, 'cargo_id: cargo não encontrado.');
  END validar;

  PROCEDURE inserir(p_nome VARCHAR2, p_cpf VARCHAR2, p_nascimento DATE, p_email VARCHAR2,
                    p_departamento_id NUMBER, p_cargo_id NUMBER, p_salario NUMBER, p_admissao DATE,
                    p_status VARCHAR2 DEFAULT 'ATIVO', p_observacoes VARCHAR2 DEFAULT NULL,
                    p_id OUT NUMBER) IS
    v_qtd NUMBER;
  BEGIN
    validar(NULL, p_nome, p_cpf, p_nascimento, p_email, p_departamento_id, p_cargo_id, p_salario, p_admissao, p_status);
    SELECT COUNT(*) INTO v_qtd FROM funcionarios WHERE cpf = REGEXP_REPLACE(p_cpf, '[^0-9]', '');
    IF v_qtd > 0 THEN RAISE_APPLICATION_ERROR(-20001, 'cpf: já existe funcionário cadastrado com este CPF.'); END IF;
    SELECT COUNT(*) INTO v_qtd FROM funcionarios WHERE email = LOWER(TRIM(p_email));
    IF v_qtd > 0 THEN RAISE_APPLICATION_ERROR(-20001, 'email: já existe funcionário cadastrado com este e-mail.'); END IF;

    INSERT INTO funcionarios (nome, cpf, data_nascimento, email, departamento_id, cargo_id, salario, data_admissao,
                              data_demissao, status, observacoes)
    VALUES (TRIM(p_nome), p_cpf, p_nascimento, p_email, p_departamento_id, p_cargo_id, p_salario, p_admissao,
            CASE WHEN p_status = 'DESLIGADO' THEN TRUNC(SYSDATE) END, p_status, p_observacoes)
    RETURNING id INTO p_id;
  EXCEPTION
    WHEN DUP_VAL_ON_INDEX THEN
      RAISE_APPLICATION_ERROR(-20001, 'cpf/email: registro duplicado.');
  END inserir;

  PROCEDURE alterar(p_id NUMBER, p_nome VARCHAR2, p_cpf VARCHAR2, p_nascimento DATE, p_email VARCHAR2,
                    p_departamento_id NUMBER, p_cargo_id NUMBER, p_salario NUMBER, p_admissao DATE,
                    p_status VARCHAR2, p_observacoes VARCHAR2 DEFAULT NULL) IS
    v_excluido TIMESTAMP; v_qtd NUMBER; v_demissao DATE;
  BEGIN
    SELECT excluido_em, data_demissao INTO v_excluido, v_demissao FROM funcionarios WHERE id = p_id;
    IF v_excluido IS NOT NULL THEN
      RAISE_APPLICATION_ERROR(-20002, 'Funcionário está na lixeira. Restaure antes de editar.');
    END IF;
    validar(p_id, p_nome, p_cpf, p_nascimento, p_email, p_departamento_id, p_cargo_id, p_salario, p_admissao, p_status);
    SELECT COUNT(*) INTO v_qtd FROM funcionarios WHERE cpf = REGEXP_REPLACE(p_cpf, '[^0-9]', '') AND id <> p_id;
    IF v_qtd > 0 THEN RAISE_APPLICATION_ERROR(-20001, 'cpf: já existe funcionário cadastrado com este CPF.'); END IF;
    SELECT COUNT(*) INTO v_qtd FROM funcionarios WHERE email = LOWER(TRIM(p_email)) AND id <> p_id;
    IF v_qtd > 0 THEN RAISE_APPLICATION_ERROR(-20001, 'email: já existe funcionário cadastrado com este e-mail.'); END IF;

    UPDATE funcionarios
       SET nome = TRIM(p_nome), cpf = p_cpf, data_nascimento = p_nascimento, email = p_email,
           departamento_id = p_departamento_id, cargo_id = p_cargo_id, salario = p_salario,
           data_admissao = p_admissao, status = p_status, observacoes = p_observacoes,
           data_demissao = CASE WHEN p_status = 'DESLIGADO' THEN NVL(v_demissao, TRUNC(SYSDATE)) END
     WHERE id = p_id;
  EXCEPTION
    WHEN NO_DATA_FOUND THEN
      RAISE_APPLICATION_ERROR(-20004, 'Funcionário não encontrado.');
  END alterar;

  PROCEDURE excluir(p_id NUMBER) IS
    v_excluido TIMESTAMP; v_qtd NUMBER;
  BEGIN
    SELECT excluido_em INTO v_excluido FROM funcionarios WHERE id = p_id FOR UPDATE;
    IF v_excluido IS NOT NULL THEN RAISE_APPLICATION_ERROR(-20004, 'Funcionário não encontrado.'); END IF;
    SELECT COUNT(*) INTO v_qtd FROM dependentes WHERE funcionario_id = p_id;
    IF v_qtd > 0 THEN
      RAISE_APPLICATION_ERROR(-20010, 'Não é possível excluir: o funcionário possui ' || v_qtd || ' dependente(s) cadastrado(s). Remova os dependentes antes.');
    END IF;
    UPDATE funcionarios SET excluido_em = SYSTIMESTAMP WHERE id = p_id;
  EXCEPTION
    WHEN NO_DATA_FOUND THEN
      RAISE_APPLICATION_ERROR(-20004, 'Funcionário não encontrado.');
  END excluir;

  PROCEDURE restaurar(p_id NUMBER) IS
    v_qtd NUMBER;
  BEGIN
    SELECT COUNT(*) INTO v_qtd FROM funcionarios WHERE id = p_id;
    IF v_qtd = 0 THEN RAISE_APPLICATION_ERROR(-20004, 'Funcionário não encontrado.'); END IF;
    UPDATE funcionarios SET excluido_em = NULL WHERE id = p_id;
  END restaurar;

  FUNCTION excluir_definitivo(p_id NUMBER) RETURN VARCHAR2 IS
  BEGIN
    DELETE FROM funcionarios WHERE id = p_id; -- trigger trg_funcionarios_bd bloqueia se houver dependentes
    IF SQL%ROWCOUNT = 0 THEN RAISE_APPLICATION_ERROR(-20004, 'Funcionário não encontrado.'); END IF;
    RETURN 'Funcionário excluído definitivamente.';
  EXCEPTION
    WHEN OTHERS THEN
      IF SQLCODE = -20010 THEN RAISE; END IF;
      RAISE;
  END excluir_definitivo;

  PROCEDURE listar(p_busca VARCHAR2 DEFAULT NULL, p_departamento_id NUMBER DEFAULT NULL,
                   p_status VARCHAR2 DEFAULT NULL, p_cursor OUT SYS_REFCURSOR) IS
    v_busca VARCHAR2(200) := '%' || UPPER(TRIM(p_busca)) || '%';
  BEGIN
    OPEN p_cursor FOR
      SELECT id, matricula, nome, cpf, TO_CHAR(data_nascimento, 'YYYY-MM-DD') AS data_nascimento, email, telefone, celular,
             departamento_id, cargo_id, salario, TO_CHAR(data_admissao, 'YYYY-MM-DD') AS data_admissao,
             data_demissao, status, observacoes, departamento_nome, cargo_titulo, idade, total_dependentes
        FROM vw_funcionarios_completo
       WHERE excluido_em IS NULL
         AND (p_busca IS NULL OR UPPER(nome) LIKE v_busca OR email LIKE LOWER(v_busca) OR matricula LIKE v_busca OR cpf LIKE REGEXP_REPLACE(v_busca, '[^0-9]', ''))
         AND (p_departamento_id IS NULL OR departamento_id = p_departamento_id)
         AND (p_status IS NULL OR status = p_status)
       ORDER BY nome;
  END listar;

  FUNCTION dashboard_json RETURN CLOB IS
    v_json CLOB;
  BEGIN
    SELECT JSON_OBJECT(
      'total_funcionarios' VALUE (SELECT COUNT(*) FROM vw_funcionarios_completo WHERE excluido_em IS NULL),
      'ativos'       VALUE (SELECT COUNT(*) FROM funcionarios WHERE excluido_em IS NULL AND status = 'ATIVO'),
      'ferias'       VALUE (SELECT COUNT(*) FROM funcionarios WHERE excluido_em IS NULL AND status = 'FERIAS'),
      'afastados'    VALUE (SELECT COUNT(*) FROM funcionarios WHERE excluido_em IS NULL AND status = 'AFASTADO'),
      'desligados'   VALUE (SELECT COUNT(*) FROM funcionarios WHERE excluido_em IS NULL AND status = 'DESLIGADO'),
      'excluidos'    VALUE (SELECT COUNT(*) FROM funcionarios WHERE excluido_em IS NOT NULL),
      'total_dependentes' VALUE (SELECT COUNT(*) FROM dependentes d JOIN funcionarios f ON f.id = d.funcionario_id WHERE f.excluido_em IS NULL),
      'idade_media'  VALUE (SELECT ROUND(AVG(idade), 1) FROM vw_funcionarios_completo WHERE excluido_em IS NULL),
      'salario_medio' VALUE (SELECT ROUND(AVG(salario), 2) FROM vw_funcionarios_completo WHERE excluido_em IS NULL),
      'aniversariantes_mes' VALUE (SELECT JSON_ARRAYAGG(JSON_OBJECT('id' VALUE id, 'nome' VALUE nome, 'dia' VALUE dia, 'departamento_nome' VALUE departamento_nome) RETURNING CLOB) FROM vw_aniversariantes_mes),
      'por_departamento' VALUE (SELECT JSON_ARRAYAGG(JSON_OBJECT('departamento_id' VALUE departamento_id, 'departamento' VALUE departamento, 'sigla' VALUE sigla, 'quantidade' VALUE quantidade, 'salario_medio' VALUE salario_medio) RETURNING CLOB) FROM vw_headcount_departamento),
      'por_status' VALUE (SELECT JSON_ARRAYAGG(JSON_OBJECT('status' VALUE status, 'quantidade' VALUE quantidade) RETURNING CLOB) FROM (SELECT status, COUNT(*) quantidade FROM funcionarios WHERE excluido_em IS NULL GROUP BY status)),
      'por_faixa_etaria' VALUE (SELECT JSON_ARRAYAGG(JSON_OBJECT('faixa' VALUE faixa, 'quantidade' VALUE quantidade) RETURNING CLOB) FROM vw_faixa_etaria)
      RETURNING CLOB) INTO v_json FROM dual;
    RETURN v_json;
  END dashboard_json;

END pkg_funcionario;
/
