-- =====================================================================
-- funcionarios-lab | Oracle — contexto de sessão, triggers de ID/matrícula,
-- bloqueio de exclusão com dependentes e auditoria (JSON nativo).
-- =====================================================================
CREATE OR REPLACE PACKAGE pkg_contexto AS
  -- A aplicação (ou o teste) define o usuário corrente antes de chamar o package:
  --   BEGIN pkg_contexto.usuario_atual := 'admin@empresa.local'; pkg_funcionario.excluir(10); END;
  usuario_atual VARCHAR2(120) := 'sistema';
END pkg_contexto;
/

-- ---------- departamentos / cargos / usuarios / auditoria: IDs por sequence ----------
CREATE OR REPLACE TRIGGER trg_departamentos_bi BEFORE INSERT ON departamentos FOR EACH ROW
BEGIN
  IF :NEW.id IS NULL THEN SELECT seq_departamentos.NEXTVAL INTO :NEW.id FROM dual; END IF;
END;
/
CREATE OR REPLACE TRIGGER trg_cargos_bi BEFORE INSERT ON cargos FOR EACH ROW
BEGIN
  IF :NEW.id IS NULL THEN SELECT seq_cargos.NEXTVAL INTO :NEW.id FROM dual; END IF;
END;
/
CREATE OR REPLACE TRIGGER trg_usuarios_bi BEFORE INSERT ON usuarios FOR EACH ROW
BEGIN
  IF :NEW.id IS NULL THEN SELECT seq_usuarios.NEXTVAL INTO :NEW.id FROM dual; END IF;
END;
/
CREATE OR REPLACE TRIGGER trg_auditoria_bi BEFORE INSERT ON auditoria FOR EACH ROW
BEGIN
  IF :NEW.id IS NULL THEN SELECT seq_auditoria.NEXTVAL INTO :NEW.id FROM dual; END IF;
  IF :NEW.usuario IS NULL THEN :NEW.usuario := NVL(pkg_contexto.usuario_atual, 'sistema'); END IF;
  :NEW.criado_em := NVL(:NEW.criado_em, SYSTIMESTAMP);
END;
/

-- ---------- funcionarios: id, matrícula, normalização ----------
CREATE OR REPLACE TRIGGER trg_funcionarios_bi BEFORE INSERT ON funcionarios FOR EACH ROW
BEGIN
  IF :NEW.id IS NULL THEN SELECT seq_funcionarios.NEXTVAL INTO :NEW.id FROM dual; END IF;
  IF :NEW.matricula IS NULL THEN :NEW.matricula := 'F' || LPAD(:NEW.id, 5, '0'); END IF;
  :NEW.cpf   := REGEXP_REPLACE(:NEW.cpf, '[^0-9]', '');
  :NEW.email := LOWER(TRIM(:NEW.email));
  :NEW.status := NVL(:NEW.status, 'ATIVO');
  :NEW.criado_em := NVL(:NEW.criado_em, SYSTIMESTAMP);
  IF :NEW.status = 'DESLIGADO' AND :NEW.data_demissao IS NULL THEN :NEW.data_demissao := TRUNC(SYSDATE); END IF;
END;
/
CREATE OR REPLACE TRIGGER trg_funcionarios_bu BEFORE UPDATE ON funcionarios FOR EACH ROW
BEGIN
  :NEW.cpf   := REGEXP_REPLACE(:NEW.cpf, '[^0-9]', '');
  :NEW.email := LOWER(TRIM(:NEW.email));
  :NEW.atualizado_em := SYSTIMESTAMP;
END;
/

-- ---------- dependentes: id + normalização ----------
CREATE OR REPLACE TRIGGER trg_dependentes_bi BEFORE INSERT ON dependentes FOR EACH ROW
BEGIN
  IF :NEW.id IS NULL THEN SELECT seq_dependentes.NEXTVAL INTO :NEW.id FROM dual; END IF;
  :NEW.cpf := REGEXP_REPLACE(:NEW.cpf, '[^0-9]', '');
  :NEW.criado_em := NVL(:NEW.criado_em, SYSTIMESTAMP);
END;
/

-- ---------- regra de negócio no banco: não excluir funcionário com dependentes ----------
CREATE OR REPLACE TRIGGER trg_funcionarios_bd BEFORE DELETE ON funcionarios FOR EACH ROW
DECLARE
  v_qtd NUMBER;
BEGIN
  SELECT COUNT(*) INTO v_qtd FROM dependentes WHERE funcionario_id = :OLD.id;
  IF v_qtd > 0 THEN
    RAISE_APPLICATION_ERROR(-20010, 'Não é possível excluir: o funcionário possui ' || v_qtd || ' dependente(s) cadastrado(s). Remova os dependentes antes.');
  END IF;
END;
/

-- ---------- auditoria (INSERT / UPDATE / DELETE) com JSON nativo ----------
CREATE OR REPLACE TRIGGER trg_funcionarios_aud AFTER INSERT OR UPDATE OR DELETE ON funcionarios FOR EACH ROW
DECLARE
  v_dados_ant CLOB;
  v_dados_nov CLOB;
  v_user VARCHAR2(120) := NVL(pkg_contexto.usuario_atual, 'sistema');
BEGIN
  IF INSERTING THEN
    v_dados_nov := JSON_OBJECT('matricula' VALUE :NEW.matricula, 'nome' VALUE :NEW.nome, 'cpf' VALUE :NEW.cpf,
      'email' VALUE :NEW.email, 'status' VALUE :NEW.status, 'salario' VALUE :NEW.salario,
      'departamento_id' VALUE :NEW.departamento_id, 'cargo_id' VALUE :NEW.cargo_id RETURNING CLOB);
    INSERT INTO auditoria(tabela, registro_id, acao, dados_novos, usuario) VALUES ('funcionarios', :NEW.id, 'INSERT', v_dados_nov, v_user);
  ELSIF UPDATING THEN
    v_dados_ant := JSON_OBJECT('nome' VALUE :OLD.nome, 'email' VALUE :OLD.email, 'status' VALUE :OLD.status, 'salario' VALUE :OLD.salario,
      'departamento_id' VALUE :OLD.departamento_id, 'cargo_id' VALUE :OLD.cargo_id, 'excluido_em' VALUE TO_CHAR(:OLD.excluido_em, 'YYYY-MM-DD HH24:MI:SS') RETURNING CLOB);
    v_dados_nov := JSON_OBJECT('nome' VALUE :NEW.nome, 'email' VALUE :NEW.email, 'status' VALUE :NEW.status, 'salario' VALUE :NEW.salario,
      'departamento_id' VALUE :NEW.departamento_id, 'cargo_id' VALUE :NEW.cargo_id, 'excluido_em' VALUE TO_CHAR(:NEW.excluido_em, 'YYYY-MM-DD HH24:MI:SS') RETURNING CLOB);
    INSERT INTO auditoria(tabela, registro_id, acao, dados_anteriores, dados_novos, usuario) VALUES ('funcionarios', :NEW.id, 'UPDATE', v_dados_ant, v_dados_nov, v_user);
  ELSE
    v_dados_ant := JSON_OBJECT('matricula' VALUE :OLD.matricula, 'nome' VALUE :OLD.nome, 'cpf' VALUE :OLD.cpf, 'email' VALUE :OLD.email RETURNING CLOB);
    INSERT INTO auditoria(tabela, registro_id, acao, dados_anteriores, usuario) VALUES ('funcionarios', :OLD.id, 'DELETE', v_dados_ant, v_user);
  END IF;
END;
/
CREATE OR REPLACE TRIGGER trg_dependentes_aud AFTER INSERT OR UPDATE OR DELETE ON dependentes FOR EACH ROW
DECLARE
  v_user VARCHAR2(120) := NVL(pkg_contexto.usuario_atual, 'sistema');
BEGIN
  IF INSERTING THEN
    INSERT INTO auditoria(tabela, registro_id, acao, dados_novos, usuario)
    VALUES ('dependentes', :NEW.id, 'INSERT',
      JSON_OBJECT('funcionario_id' VALUE :NEW.funcionario_id, 'nome' VALUE :NEW.nome, 'parentesco' VALUE :NEW.parentesco,
                  'data_nascimento' VALUE TO_CHAR(:NEW.data_nascimento, 'YYYY-MM-DD') RETURNING CLOB), v_user);
  ELSIF UPDATING THEN
    INSERT INTO auditoria(tabela, registro_id, acao, dados_anteriores, dados_novos, usuario)
    VALUES ('dependentes', :NEW.id, 'UPDATE',
      JSON_OBJECT('nome' VALUE :OLD.nome, 'parentesco' VALUE :OLD.parentesco RETURNING CLOB),
      JSON_OBJECT('nome' VALUE :NEW.nome, 'parentesco' VALUE :NEW.parentesco RETURNING CLOB), v_user);
  ELSE
    INSERT INTO auditoria(tabela, registro_id, acao, dados_anteriores, usuario)
    VALUES ('dependentes', :OLD.id, 'DELETE',
      JSON_OBJECT('funcionario_id' VALUE :OLD.funcionario_id, 'nome' VALUE :OLD.nome, 'parentesco' VALUE :OLD.parentesco RETURNING CLOB), v_user);
  END IF;
END;
/
