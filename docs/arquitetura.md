# Arquitetura e decisões · funcionarios-lab

## 1. Princípio condutor

> **Um domínio, um contrato, N stacks.**

O valor da entrega não está em “ter 5 CRUDs diferentes”, e sim em **um CRUD só**, com comportamento verificável e idêntico, implementado em linguagens diferentes. Isso só é possível porque três coisas são compartilhadas:

1. **Contrato HTTP** — `spec/openapi.yaml` (todas as rotas, payloads, códigos de status e regras).
2. **Banco** — `data/empresa.sqlite` (mesmo schema, mesmos dados, mesmas views e triggers).
3. **Suíte de aceitação** — `tests/contract_test.py` (53 verificações executadas contra qualquer URL base).

E duas coisas são convencionadas para permitir interoperabilidade:

- **JWT HS256 com segredo compartilhado** (`JWT_SECRET`, default `funcionarios-lab-secret-2026`) — o token emitido pelo PHP é aceito pelo Node, Flask, .NET e Java.
- **Hash de senha PBKDF2-HMAC-SHA256** (`pbkdf2_sha256$120000$salt_hex$hash_hex`) — implementável só com biblioteca padrão nas 5 linguagens, sem `bcrypt` nativo em cada uma.

## 2. Visão de componentes

```mermaid
flowchart TB
  subgraph Cliente
    SPA["SPA (app.html + app.js + styles.css)\nBootstrap 5 (CDN) · Chart.js (CDN)\nfetch('/api/v1/...') · JWT em localStorage"]
  end
  subgraph "APIs : /api/v1 (contrato idêntico)"
    PHP["PHP 8.4 :8080\nfront controller + PDO SQLite\n+ /docs (Swagger UI) + CSV + ViaCEP"]
    NODE["Node 26 :3001\nExpress 5 + node:sqlite"]
    FLASK["Python 3.13 :5000\nFlask + sqlite3"]
    NET["C# .NET 8 :5080\nASP.NET Core minimal API + Microsoft.Data.Sqlite"]
    JAVA["Java 21 :7070\nHttpServer + sqlite-jdbc + Gson"]
  end
  subgraph "Persistência (mesma modelagem lógica)"
    SQLITE[("SQLite\ndata/empresa.sqlite\n6 tabelas · 4 views · 6 triggers")]
    MYSQL[("MySQL 8\nspec/schema_mysql.sql\n(artefato)")]
    ORACLE[("Oracle 19c+/23ai\ndb/oracle/\n(artefato PL/SQL)")]
  end
  SPA -->|"HTTP + Authorization: Bearer"| PHP & NODE & FLASK & NET & JAVA
  PHP & NODE & FLASK & NET & JAVA --> SQLITE
  SQLITE -. "mesmo domínio" .-> MYSQL & ORACLE
```

> Versões animadas (GIF e MP4) destes diagramas em `docs/diagramas/`: `fluxo-requisicao`, `multi-stack`, `ciclo-vida`, `modelo-er`, `dependentes` e `pipeline-ci` — geradas por `tools/animacao/build_all.ps1` (ver `tools/animacao/README.md`).

## 3. Fluxo de uma requisição

![Fluxo completo de uma requisição](diagramas/fluxo-requisicao.gif)

```mermaid
sequenceDiagram
  autonumber
  participant U as Usuário (SPA)
  participant A as API (ex.: PHP)
  participant J as jwt_decode + RBAC
  participant V as Validação de domínio
  participant DB as SQLite (+ triggers)
  U->>A: POST /api/v1/funcionarios { ..., Authorization: Bearer <JWT> }
  A->>J: assinatura HS256, exp, papel ∈ {ADMIN, RH}
  J-->>A: payload válido (sub, nome, email, papel)
  A->>V: CPF válido? único? e-mail único? idade 16–100? admissão ≤ hoje? cargo pertence ao departamento?
  V-->>A: 422 { erro, detalhes:{campo:msg} } se inválido
  A->>DB: INSERT (matrícula temporária) → id → UPDATE matrícula 'F00042'
  DB-->>DB: trigger trg_funcionarios_ai → auditoria (INSERT + JSON)
  DB-->>A: funcionário (via vw_funcionarios_completo)
  A-->>U: 201 { funcionario, mensagem }
  U->>U: toast + fecha modal + recarrega lista (busca/página preservadas)
```

Regras de erro padronizadas em todas as stacks:

| Situação | Status | Corpo |
|---|---|---|
| Sem token / token inválido ou expirado | 401 | `{ "erro": "..." }` |
| Perfil sem permissão (ex.: LEITOR escrevendo) | 403 | `{ "erro": "Acesso negado para o seu perfil (LEITOR)." }` |
| Recurso inexistente | 404 | `{ "erro": "Funcionário não encontrado." }` |
| Validação de campos | 422 | `{ "erro": "Erro de validação", "detalhes": { "cpf": "CPF inválido." } }` |
| Excluir com dependentes / editar na lixeira | 409 | `{ "erro": "...", "dependentes": 2 }` |
| Rota desconhecida / JSON quebrado | 404 / 400 | `{ "erro": "..." }` |

## 4. Estrutura de pastas e responsabilidades

```
apis/php/
  public/index.php      front controller: /api/v1/* → API | /docs | /openapi.yaml | SPA
  public/app.html       shell da SPA (Bootstrap 5, Chart.js, 5 modais)
  public/assets/app.js  toda a SPA (router por hash, fetch, gráficos, CRUD, dependentes, CSV)
  public/assets/styles.css  tema claro/escuro + layout (sidebar, KPIs, timeline)
  src/helpers.php       PDO, JWT HS256, PBKDF2, CPF, datas, CORS, respostas
  src/api.php           rotas, validações, SQL, dashboard, auditoria, CSV
apis/<stack>/           mesma API em Node, Flask, .NET e Java (~200–450 linhas cada)
spec/                   openapi.yaml + schema.sqlite.sql + schema_mysql.sql
db/oracle/              DDL, PKG_CONTEXTO, triggers, PKG_FUNCIONARIO, PKG_DEPENDENTE, views, seed, testes
tests/contract_test.py  53 verificações independentes de stack
scripts/                seed.py (Faker, determinístico), start-all.ps1, stop-all.ps1, run_contract_tests.ps1
infra/                  docker-compose.yml (MySQL, Postgres, Mongo, Redis, perfil Oracle)
```

## 5. Modelo de dados (SQLite — resumo)

```mermaid
erDiagram
  DEPARTAMENTOS {
    int id PK
    text nome UK
    text sigla UK
    text centro_custo
  }
  CARGOS {
    int id PK
    text titulo
    text nivel "JUNIOR|PLENO|SENIOR|ESPECIALISTA|GESTOR"
    real salario_base_min
    int departamento_id FK
  }
  FUNCIONARIOS {
    int id PK
    text matricula UK "F00000 (gerada)"
    text nome
    text cpf UK "11 dígitos, validado"
    date data_nascimento
    text email UK
    int departamento_id FK
    int cargo_id FK
    real salario
    date data_admissao
    date data_demissao
    text status "ATIVO|FERIAS|AFASTADO|DESLIGADO"
    datetime excluido_em "soft delete"
  }
  DEPENDENTES {
    int id PK
    int funcionario_id FK
    text nome
    date data_nascimento
    text parentesco
    text cpf "opcional, validado"
    int deficiente
    int estudante
  }
  USUARIOS {
    int id PK
    text email UK
    text senha_hash "pbkdf2_sha256$..."
    text papel "ADMIN|RH|LEITOR"
  }
  AUDITORIA {
    int id PK
    text tabela
    int registro_id
    text acao "INSERT|UPDATE|DELETE"
    json dados_anteriores
    json dados_novos
    text usuario
  }
  DEPARTAMENTOS ||--o{ CARGOS : tem
  DEPARTAMENTOS ||--o{ FUNCIONARIOS : aloca
  CARGOS ||--o{ FUNCIONARIOS : ocupa
  FUNCIONARIOS ||--o{ DEPENDENTES : "possui (CASCADE)"
```

Detalhes em `docs/dominio.md` e no DDL `spec/schema.sqlite.sql`.

## 6. Segurança

| Camada | Implementação | Onde |
|---|---|---|
| Autenticação | JWT HS256, exp 2h, `Authorization: Bearer` | todas as stacks (stdlib) |
| Senhas | PBKDF2-HMAC-SHA256, 120k iterações, salt 16 bytes | seed.py + verificadores em cada stack |
| Autorização | `ADMIN`/`RH` escrevem; `LEITOR` só lê; auditoria só ADMIN/RH | middleware decorator por rota |
| Injeção SQL | prepared statements / parâmetros; ordenação por whitelist | todas as stacks |
| XSS | `escapeHtml()` em toda interpolação da SPA; `htmlspecialchars` não aplicável (API JSON) | app.js |
| LGPD | dados fictícios, CPF mascarado na UI, soft delete, trilha de auditoria | seed + triggers + UI |
| CORS | `Access-Control-Allow-Origin: *` + preflight 204 (ambiente de laboratório) | todas as stacks |

**Não implementado:** rate limiting, refresh token/revogação, CSRF (API stateless), CSP, HTTPS — citados como evolução.

## 7. Por que cada escolha (ADRs resumidos)

- **AD-01 · SQLite compartilhado.** Em 1h, instalar e configurar MySQL/Postgres/Oracle em 5 stacks era inviável; SQLite roda embutido em PHP, Node 26 (`node:sqlite`), Python, .NET e Java (1 jar). Efeito colateral desejável: qualquer stack lê o que a outra gravou.
- **AD-02 · PHP puro como referência.** A entrega oficial era PHP; sem framework o código é explícito (PDO, prepared statements, validações), instala em qualquer lugar com `php -S` e rendeu o PHP como item **executado** da planilha (que estava em 0).
- **AD-03 · SPA em JS puro + CDN.** Bootstrap 5, Bootstrap Icons e Chart.js via CDN eliminam `npm install`/build; a SPA é um arquivo JS único, com router por hash e fetch com JWT. Permitiu entregar dashboard, CRUD, dependentes, lixeira, auditoria e CSV sem bundler.
- **AD-04 · JWT/PBKDF2 com stdlib.** Evita 5 bibliotecas diferentes de JWT/bcrypt; o mesmo token vale em todas as stacks.
- **AD-05 · Auditoria por triggers no banco.** Garante trilha mesmo se uma stack esquecer de gravar; JSON nativo (SQLite `json_object`, Oracle `JSON_OBJECT ... RETURNING CLOB`).
- **AD-06 · Oracle/PL/SQL como package + Java/IntelliJ no ecossistema.** O centro usa Oracle/PL SQL: as regras foram escritas como `PKG_FUNCIONARIO`/`PKG_DEPENDENTE`, triggers de bloqueio/auditoria, views e testes PL/SQL. Não executado aqui (sem instância), pronto para rodar lá.
- **AD-07 · Contrato executável em vez de Postman.** `contract_test.py` (stdlib Python) roda sem instalar nada e cobre 53 casos; o OpenAPI fica em `/docs` para Swagger UI/Postman.
- **AD-08 · Java com HttpServer/Gson/sqlite-jdbc.** Sem Maven/Gradle na máquina, 2 jars e `javac` entregam a stack Java em segundos; Quarkus/Spring ficam para o roadmap.

## 8. Comparativo das implementações

| Aspecto | PHP | Node | Flask | .NET | Java |
|---|---|---|---|---|---|
| Linhas (aprox.) | ~900 (API+SPA) | ~330 | ~460 | ~560 | ~520 |
| Dependências | nenhuma | express | flask | Microsoft.Data.Sqlite | sqlite-jdbc, gson |
| Início | `php -S` | `node server.js` | `python app.py` | `.exe` / `dotnet run` | `java -cp ... Api` |
| Porta | 8080 | 3001 | 5000 | 5080 | 7070 |
| Extras | SPA, /docs, CSV, ViaCEP | — | — | — | — |
| Contrato | 53/53 | 53/53 | 53/53 | 53/53 | 53/53 |

## 9. Estratégia de testes

1. **Contrato (obrigatório para todas):** `python tests/contract_test.py <base_url>` — 53 checks: health/CORS, login inválido/válido, RBAC (LEITOR 403), JWT ausente/inválido, departamentos/cargos, paginação, shape, 7 validações de criação, CPF/e-mail duplicados, busca por nome/CPF/máscara, filtros, ordenação, detalhe, update, dependentes (validação, CRUD, bloqueio 409), soft delete/lixeira/restore, dashboard (chaves + consistência), auditoria (trigger + 403 para LEITOR), 404 JSON. **Resultado: 53/53 nas 5 stacks.**
2. **Cross-stack:** `python tests/cross_stack_test.py` — 21 checks: JWT do PHP aceito nas 5 stacks; funcionário criado no Node lido nas outras 4; dependente criado no Java visto no PHP/.NET e bloqueando exclusão no Flask; dependente removido no .NET; soft delete no Flask visível na lixeira do Java; restore no .NET confirmado no PHP; auditoria registra ações de stacks diferentes. **Resultado: 21/21.**
3. **Smoke de UI:** `node tests/ui_smoke.js` — Edge headless via CDP: login real pela tela, dashboard (6 KPIs, 4 canvases), listagem paginada, busca por nome, seleção em lote, modal de detalhe; **0 erros JS**; screenshots em `docs/screenshots/`.
4. **O que falta:** unitários por stack, E2E Playwright, carga (k6), análise estática.

## 10. Limites conhecidos e evolução

- SQLite serializa escrita (WAL não habilitado); ok para laboratório, não para produção multiusuário.
- `usuario` na auditoria SQLite é `'sistema'` (trigger não conhece o JWT); no Oracle, `pkg_contexto.usuario_atual` resolve.
- Oracle/MySQL/Docker/CI não executados nesta máquina (ver status na matriz de cobertura).
- Próxima onda: Laravel+Filament, Django admin, React+Tailwind, Postgres/Mongo/Redis, OpenShift, Playwright, Postman/Newman.
