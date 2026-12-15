-- =====================================================================
-- funcionarios-lab | Oracle PL/SQL — PKG_DEPENDENTE (CRUD aninhado)
-- =====================================================================
CREATE OR REPLACE PACKAGE pkg_dependente AS
  PROCEDURE validar(p_id NUMBER, p_funcionario_id NUMBER, p_nome VARCHAR2, p_nascimento DATE,
                    p_parentesco VARCHAR2, p_cpf VARCHAR2 DEFAULT NULL, p_deficiente NUMBER DEFAULT 0, p_estudante NUMBER DEFAULT 0);
  PROCEDURE inserir(p_funcionario_id NUMBER, p_nome VARCHAR2, p_nascimento DATE, p_parentesco VARCHAR2,
                    p_cpf VARCHAR2 DEFAULT NULL, p_deficiente NUMBER DEFAULT 0, p_estudante NUMBER DEFAULT 0,
                    p_id OUT NUMBER);
  PROCEDURE alterar(p_id NUMBER, p_nome VARCHAR2, p_nascimento DATE, p_parentesco VARCHAR2,
                    p_cpf VARCHAR2 DEFAULT NULL, p_deficiente NUMBER DEFAULT 0, p_estudante NUMBER DEFAULT 0);
  PROCEDURE excluir(p_id NUMBER);
  FUNCTION  listar(p_funcionario_id NUMBER) RETURN SYS_REFCURSOR;
END pkg_dependente;
/

CREATE OR REPLACE PACKAGE BODY pkg_dependente AS

  PROCEDURE validar(p_id NUMBER, p_funcionario_id NUMBER, p_nome VARCHAR2, p_nascimento DATE,
                    p_parentesco VARCHAR2, p_cpf VARCHAR2 DEFAULT NULL, p_deficiente NUMBER DEFAULT 0, p_estudante NUMBER DEFAULT 0) IS
    v_qtd NUMBER;
  BEGIN
    IF p_nome IS NULL OR LENGTH(TRIM(p_nome)) < 2 THEN
      RAISE_APPLICATION_ERROR(-20001, 'nome: informe o nome do dependente.');
    END IF;
    IF p_nascimento IS NULL OR p_nascimento > TRUNC(SYSDATE) THEN
      RAISE_APPLICATION_ERROR(-20001, 'data_nascimento: data de nascimento inválida ou no futuro.');
    END IF;
    IF p_parentesco NOT IN ('FILHO','FILHA','CONJUGE','COMPANHEIRO','ENTEADO','ENTEADA','PAI','MAE','OUTRO') THEN
      RAISE_APPLICATION_ERROR(-20001, 'parentesco: parentesco inválido.');
    END IF;
    IF p_cpf IS NOT NULL THEN
      IF NOT pkg_funcionario.cpf_valido(p_cpf) THEN
        RAISE_APPLICATION_ERROR(-20001, 'cpf: CPF do dependente inválido.');
      END IF;
      SELECT COUNT(*) INTO v_qtd FROM dependentes WHERE cpf = REGEXP_REPLACE(p_cpf, '[^0-9]', '') AND id <> NVL(p_id, -1);
      IF v_qtd > 0 THEN RAISE_APPLICATION_ERROR(-20001, 'cpf: já existe dependente cadastrado com este CPF.'); END IF;
    END IF;
  END validar;

  PROCEDURE inserir(p_funcionario_id NUMBER, p_nome VARCHAR2, p_nascimento DATE, p_parentesco VARCHAR2,
                    p_cpf VARCHAR2 DEFAULT NULL, p_deficiente NUMBER DEFAULT 0, p_estudante NUMBER DEFAULT 0,
                    p_id OUT NUMBER) IS
    v_excluido TIMESTAMP;
  BEGIN
    SELECT excluido_em INTO v_excluido FROM funcionarios WHERE id = p_funcionario_id;
    IF v_excluido IS NOT NULL THEN RAISE_APPLICATION_ERROR(-20002, 'Funcionário está na lixeira.'); END IF;
    validar(NULL, p_funcionario_id, p_nome, p_nascimento, p_parentesco, p_cpf, p_deficiente, p_estudante);
    INSERT INTO dependentes (funcionario_id, nome, data_nascimento, parentesco, cpf, deficiente, estudante)
    VALUES (p_funcionario_id, TRIM(p_nome), p_nascimento, p_parentesco, p_cpf, NVL(p_deficiente, 0), NVL(p_estudante, 0))
    RETURNING id INTO p_id;
  EXCEPTION
    WHEN NO_DATA_FOUND THEN
      RAISE_APPLICATION_ERROR(-20004, 'Funcionário não encontrado.');
  END inserir;

  PROCEDURE alterar(p_id NUMBER, p_nome VARCHAR2, p_nascimento DATE, p_parentesco VARCHAR2,
                    p_cpf VARCHAR2 DEFAULT NULL, p_deficiente NUMBER DEFAULT 0, p_estudante NUMBER DEFAULT 0) IS
    v_fid NUMBER;
  BEGIN
    SELECT funcionario_id INTO v_fid FROM dependentes WHERE id = p_id;
    validar(p_id, v_fid, p_nome, p_nascimento, p_parentesco, p_cpf, p_deficiente, p_estudante);
    UPDATE dependentes
       SET nome = TRIM(p_nome), data_nascimento = p_nascimento, parentesco = p_parentesco, cpf = p_cpf,
           deficiente = NVL(p_deficiente, 0), estudante = NVL(p_estudante, 0)
     WHERE id = p_id;
  EXCEPTION
    WHEN NO_DATA_FOUND THEN
      RAISE_APPLICATION_ERROR(-20004, 'Dependente não encontrado.');
  END alterar;

  PROCEDURE excluir(p_id NUMBER) IS
  BEGIN
    DELETE FROM dependentes WHERE id = p_id;
    IF SQL%ROWCOUNT = 0 THEN RAISE_APPLICATION_ERROR(-20004, 'Dependente não encontrado.'); END IF;
  END excluir;

  FUNCTION listar(p_funcionario_id NUMBER) RETURN SYS_REFCURSOR IS
    v_cur SYS_REFCURSOR;
  BEGIN
    OPEN v_cur FOR
      SELECT id, funcionario_id, nome, TO_CHAR(data_nascimento, 'YYYY-MM-DD') AS data_nascimento, parentesco, cpf,
             deficiente, estudante, FLOOR(MONTHS_BETWEEN(TRUNC(SYSDATE), data_nascimento) / 12) AS idade
        FROM dependentes WHERE funcionario_id = p_funcionario_id ORDER BY data_nascimento, nome;
    RETURN v_cur;
  END listar;

END pkg_dependente;
/
