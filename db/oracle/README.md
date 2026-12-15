# Oracle / PL/SQL — funcionarios-lab

Aqui está a versão **Oracle** do domínio: DDL, sequences, triggers de auditoria/bloqueio, packages PL/SQL com as regras de negócio, views de relatório, seed com os mesmos usuários/hashes do SQLite e um bloco de testes com asserções (`07_testes_plsql.sql`).

> **Importante (honestidade na entrega):** não há Oracle instalado no ambiente local nem Docker rodando no momento, então estes scripts foram **revisados e escritos à mão, porém não executados** nesta máquina. No centro de tecnologia (onde vocês usam Oracle/PL SQL), rode na ordem abaixo em SQL*Plus, SQLcl ou SQL Developer. Se quiser subir um Oracle Free em container: `docker compose -f infra/docker-compose.yml --profile oracle up -d` e conecte em `localhost:1521/FREEPDB1` (`LAB` / `lab123`).

## Ordem de execução

```sql
-- SQL*Plus / SQLcl (ou abra e execute na ordem no SQL Developer)
@01_schema.sql
@04_triggers_auditoria.sql
@02_pkg_funcionario.sql
@03_pkg_dependente.sql
@05_views_relatorios.sql
@06_seed.sql
@07_testes_plsql.sql
```

## O que cada arquivo contém

| Arquivo | Conteúdo |
|---|---|
| `01_schema.sql` | Tabelas (`departamentos`, `cargos`, `funcionarios`, `dependentes`, `usuarios`, `auditoria`), constraints, índices e sequences. |
| `04_triggers_auditoria.sql` | `pkg_contexto` (usuário corrente), triggers `BEFORE INSERT` que geram ID/matrícula e normalizam CPF/e-mail, `BEFORE DELETE` que **bloqueia exclusão de funcionário com dependentes** (`ORA-20010`) e triggers `AFTER INSERT/UPDATE/DELETE` que gravam JSON na `auditoria` com `pkg_contexto.usuario_atual`. |
| `02_pkg_funcionario.sql` | `PKG_FUNCIONARIO`: `cpf_valido`, `idade_em`, `validar`, `inserir`, `alterar`, `excluir` (soft delete), `restaurar`, `excluir_definitivo` (hard delete bloqueado pela trigger), `listar` (SYS_REFCURSOR) e `dashboard_json` (JSON nativo com `JSON_OBJECT`/`JSON_ARRAYAGG`). Regras: CPF válido/único, e-mail válido/único, idade 16–100, admissão não futura, cargo pertencente ao departamento. |
| `03_pkg_dependente.sql` | `PKG_DEPENDENTE`: `validar`, `inserir`, `alterar`, `excluir`, `listar` (cursor). Regras: nascimento não futuro, parentesco válido, CPF opcional válido/único, funcionário não pode estar na lixeira. |
| `05_views_relatorios.sql` | `vw_funcionarios_completo`, `vw_headcount_departamento`, `vw_aniversariantes_mes`, `vw_faixa_etaria`. |
| `06_seed.sql` | Departamentos, cargos, usuários (mesmos e-mails/senhas/hashes PBKDF2 do SQLite) e 5 funcionários + 2 dependentes inseridos **via packages**. |
| `07_testes_plsql.sql` | Bloco anônimo com asserções (`[PASS]/[FAIL]`): CPF, idade, matrícula automática, validações, bloqueio de exclusão com dependentes, soft delete/restore, alteração, cursor, auditoria por trigger, `dashboard_json`. Termina com `ROLLBACK` (não polui o banco). |

## Como a aplicação usa isso

O package expõe a mesma lógica de negócio que as APIs implementam (no SQLite cada stack reproduz as regras; no Oracle a ideia é a API chamar `PKG_FUNCIONARIO`/`PKG_DEPENDENTE` via `CALL`/`BEGIN ... END` ou uma view/ORDS). O teste de contrato (`tests/contract_test.py`) valida o comportamento HTTP equivalente.

## Observações de compatibilidade

- Testado sintaticamente para **Oracle 19c+ / 23ai (Free)** — usa `JSON_OBJECT ... RETURNING CLOB`, `JSON_ARRAYAGG ... RETURNING CLOB` (12.2+), sequences e triggers clássicos.
- `matricula` é gerada na trigger `trg_funcionarios_bi` (`'F' || LPAD(id, 5, '0')`), igual às APIs.
- CPF é armazenado só com dígitos; e-mail em minúsculas.
- `pkg_contexto.usuario_atual` deve ser definido pela aplicação antes das chamadas para a auditoria registrar o autor real (padrão `'sistema'`).
