-- =====================================================================
-- funcionarios-lab | Oracle — testes PL/SQL (bloco anônimo com asserções)
-- Executar no SQL*Plus/SQLcl/SQL Developer com SERVEROUTPUT ON.
-- Tudo roda dentro de uma transação e é revertido (ROLLBACK) ao final.
-- =====================================================================
SET SERVEROUTPUT ON SIZE UNLIMITED;

DECLARE
  v_id NUMBER; v_qtd NUMBER; v_txt CLOB; v_cur SYS_REFCURSOR;
  v_f_id NUMBER; v_f_mat VARCHAR2(20); v_f_nome VARCHAR2(160); v_f_cpf VARCHAR2(20); v_f_nasc VARCHAR2(20);
  v_f_email VARCHAR2(160); v_f_tel VARCHAR2(30); v_f_cel VARCHAR2(30); v_f_dep NUMBER; v_f_car NUMBER; v_f_sal NUMBER;
  v_f_adm VARCHAR2(20); v_f_dem DATE; v_f_st VARCHAR2(12); v_f_obs VARCHAR2(1000); v_f_depnome VARCHAR2(120);
  v_f_carnome VARCHAR2(120); v_f_idade NUMBER; v_f_qtddep NUMBER;
  v_ok PLS_INTEGER := 0; v_fail PLS_INTEGER := 0;
  v_tec NUMBER; v_jur NUMBER; v_cargo_tec NUMBER; v_cargo_jur NUMBER;
  PROCEDURE checar(p_nome VARCHAR2, p_cond BOOLEAN) IS
  BEGIN
    IF NVL(p_cond, FALSE) THEN v_ok := v_ok + 1; DBMS_OUTPUT.PUT_LINE('[PASS] ' || p_nome);
    ELSE v_fail := v_fail + 1; DBMS_OUTPUT.PUT_LINE('[FAIL] ' || p_nome); END IF;
  END;
  PROCEDURE esperar_erro(p_nome VARCHAR2, p_codigo NUMBER) IS
  BEGIN
    DBMS_OUTPUT.PUT_LINE('[FAIL] ' || p_nome || ' (nenhum erro levantado)'); v_fail := v_fail + 1;
  EXCEPTION WHEN OTHERS THEN
    IF SQLCODE = p_codigo THEN v_ok := v_ok + 1; DBMS_OUTPUT.PUT_LINE('[PASS] ' || p_nome || ' -> ORA-' || ABS(SQLCODE));
    ELSE v_fail := v_fail + 1; DBMS_OUTPUT.PUT_LINE('[FAIL] ' || p_nome || ' -> ORA-' || ABS(SQLCODE) || ': ' || SQLERRM); END IF;
  END;
BEGIN
  SELECT id INTO v_tec FROM departamentos WHERE sigla = 'TEC';
  SELECT id INTO v_jur FROM departamentos WHERE sigla = 'JUR';
  SELECT id INTO v_cargo_tec FROM cargos WHERE departamento_id = v_tec AND ROWNUM = 1;
  SELECT id INTO v_cargo_jur FROM cargos WHERE departamento_id = v_jur AND ROWNUM = 1;
  pkg_contexto.usuario_atual := 'teste@empresa.local';

  -- 1) CPF
  checar('cpf_valido aceita CPF válido', pkg_funcionario.cpf_valido('52998224725'));
  checar('cpf_valido rejeita CPF inválido', NOT pkg_funcionario.cpf_valido('11111111111'));
  -- 2) idade
  checar('idade_em calcula idade', pkg_funcionario.idade_em(ADD_MONTHS(TRUNC(SYSDATE), -12 * 30)) BETWEEN 29 AND 31);

  -- 3) inserir válido (matrícula e id gerados por trigger)
  pkg_funcionario.inserir('Teste PLSQL Um', '16899535009', DATE '1990-05-20', 'teste.plsql1@empresa.local',
    v_tec, v_cargo_tec, 5000, TRUNC(SYSDATE) - 100, 'ATIVO', 'teste', v_id);
  checar('inserir funcionário gera id e matrícula F+5 dígitos',
    v_id IS NOT NULL AND (SELECT matricula FROM funcionarios WHERE id = v_id) = 'F' || LPAD(v_id, 5, '0'));

  -- 4) validações
  BEGIN
    pkg_funcionario.inserir('Teste CPF Ruim', '11111111111', DATE '1990-05-20', 'teste.cpf@empresa.local',
      v_tec, v_cargo_tec, 5000, SYSDATE, 'ATIVO', NULL, v_qtd);
    esperar_erro('deveria rejeitar CPF inválido', -20001);
  EXCEPTION WHEN OTHERS THEN
    IF SQLCODE = -20001 THEN v_ok := v_ok + 1; DBMS_OUTPUT.PUT_LINE('[PASS] rejeita CPF inválido -> ORA-20001');
    ELSE v_fail := v_fail + 1; DBMS_OUTPUT.PUT_LINE('[FAIL] CPF inválido -> ' || SQLERRM); END IF;
  END;
  BEGIN
    pkg_funcionario.inserir('Teste Cargo Errado', '39053344705', DATE '1990-05-20', 'teste.cargo@empresa.local',
      v_tec, v_cargo_jur, 5000, SYSDATE, 'ATIVO', NULL, v_qtd);
    esperar_erro('deveria rejeitar cargo de outro departamento', -20001);
  EXCEPTION WHEN OTHERS THEN
    IF SQLCODE = -20001 THEN v_ok := v_ok + 1; DBMS_OUTPUT.PUT_LINE('[PASS] rejeita cargo de outro departamento -> ORA-20001');
    ELSE v_fail := v_fail + 1; DBMS_OUTPUT.PUT_LINE('[FAIL] cargo errado -> ' || SQLERRM); END IF;
  END;
  BEGIN
    pkg_funcionario.inserir('Teste CPF Duplicado', '16899535009', DATE '1990-05-20', 'teste.dup@empresa.local',
      v_tec, v_cargo_tec, 5000, SYSDATE, 'ATIVO', NULL, v_qtd);
    esperar_erro('deveria rejeitar CPF duplicado', -20001);
  EXCEPTION WHEN OTHERS THEN
    IF SQLCODE = -20001 THEN v_ok := v_ok + 1; DBMS_OUTPUT.PUT_LINE('[PASS] rejeita CPF duplicado -> ORA-20001');
    ELSE v_fail := v_fail + 1; DBMS_OUTPUT.PUT_LINE('[FAIL] CPF duplicado -> ' || SQLERRM); END IF;
  END;

  -- 5) dependente + bloqueio de exclusão
  pkg_dependente.inserir(v_id, 'Dependente Teste', TRUNC(SYSDATE) - 365 * 8, 'FILHO', NULL, 0, 1, v_qtd);
  checar('dependente inserido', v_qtd IS NOT NULL);
  BEGIN
    pkg_funcionario.excluir(v_id);
    esperar_erro('excluir funcionário com dependente deve falhar', -20010);
  EXCEPTION WHEN OTHERS THEN
    IF SQLCODE = -20010 THEN v_ok := v_ok + 1; DBMS_OUTPUT.PUT_LINE('[PASS] excluir com dependente bloqueado -> ORA-20010');
    ELSE v_fail := v_fail + 1; DBMS_OUTPUT.PUT_LINE('[FAIL] bloqueio dependente -> ' || SQLERRM); END IF;
  END;

  -- 6) soft delete / restaurar
  pkg_dependente.excluir(v_qtd);
  pkg_funcionario.excluir(v_id);
  checar('soft delete preenche excluido_em', (SELECT excluido_em FROM funcionarios WHERE id = v_id) IS NOT NULL);
  pkg_funcionario.restaurar(v_id);
  checar('restaurar limpa excluido_em', (SELECT excluido_em FROM funcionarios WHERE id = v_id) IS NULL);

  -- 7) alterar
  pkg_funcionario.alterar(v_id, 'Teste PLSQL Um Editado', '16899535009', DATE '1990-05-20', 'teste.plsql1@empresa.local',
    v_tec, v_cargo_tec, 5555, TRUNC(SYSDATE) - 100, 'FERIAS', 'editado');
  checar('alterar atualiza nome/salário/status', (SELECT nome || '|' || salario || '|' || status FROM funcionarios WHERE id = v_id) = 'Teste PLSQL Um Editado|5555|FERIAS');

  -- 8) listar (cursor)
  pkg_funcionario.listar('Teste PLSQL', v_tec, 'FERIAS', v_cur);
  FETCH v_cur INTO v_f_id, v_f_mat, v_f_nome, v_f_cpf, v_f_nasc, v_f_email, v_f_tel, v_f_cel, v_f_dep, v_f_car,
                  v_f_sal, v_f_adm, v_f_dem, v_f_st, v_f_obs, v_f_depnome, v_f_carnome, v_f_idade, v_f_qtddep;
  checar('listar retorna o funcionário filtrado', v_cur%FOUND AND v_f_id = v_id AND v_f_nome = 'Teste PLSQL Um Editado');
  CLOSE v_cur;

  -- 9) auditoria (trigger)
  SELECT COUNT(*) INTO v_qtd FROM auditoria WHERE tabela = 'funcionarios' AND registro_id = v_id AND acao = 'UPDATE';
  checar('trigger de auditoria registrou UPDATE', v_qtd >= 2);
  SELECT COUNT(*) INTO v_qtd FROM auditoria WHERE tabela = 'dependentes' AND acao IN ('INSERT','DELETE');
  checar('trigger de auditoria registrou dependente', v_qtd >= 1);
  SELECT COUNT(*) INTO v_qtd FROM auditoria WHERE usuario = 'teste@empresa.local';
  checar('pkg_contexto.usuario_atual propagou para auditoria', v_qtd >= 3);

  -- 10) dashboard JSON
  v_txt := pkg_funcionario.dashboard_json;
  checar('dashboard_json gera JSON com chaves esperadas',
    v_txt IS NOT NULL AND DBMS_LOB.INSTR(v_txt, '"total_funcionarios"') > 0 AND DBMS_LOB.INSTR(v_txt, '"por_departamento"') > 0);

  DBMS_OUTPUT.PUT_LINE('=== RESULTADO: ' || v_ok || ' PASS / ' || v_fail || ' FAIL ===');
  ROLLBACK; -- não deixa lixo de teste no banco
EXCEPTION
  WHEN OTHERS THEN
    DBMS_OUTPUT.PUT_LINE('ERRO INESPERADO: ORA-' || ABS(SQLCODE) || ' ' || SQLERRM);
    ROLLBACK;
    RAISE;
END;
/
