# funcionarios-lab
### Do wireframe de papel a um CRUD corporativo

> Roteiro de apresentação em Markdown — cada bloco entre `---` é um slide.
> Repositório: `funcionarios-lab` · dados 100% fictícios (LGPD) · stack de referência: **PHP 8.4 + SQLite**

---

## 1. O ponto de partida

**Exercício recebido:** CRUD de Funcionário em PHP, a partir de 3 telas desenhadas à mão.

| Tela | O que o wireframe pedia |
|---|---|
| **Tela 1 — Funcionário** | Busca por `Nome`, botões `Consulta` e `Incluir`, listagem `Nome | Data Nascimento` com checkbox de seleção por linha (“Selecionado”) |
| **Tela 2 — Alterar Funcionário** | Título originalmente “Consulta”, riscado e trocado por `Alterar`; campos Nome, Data Nascimento, E-mail; botões `Alterar` e `Excluir` |
| **Tela 3 — Incluir Funcionário** | Campos Nome, Data Nascimento, E-mail; botão `Incluir` |

**Leitura:** o wireframe é um CRUD clássico com lista filtrável e seleção por linha. Dependentes seriam o próximo passo “mais avançado”.

---

## 2. O que virou (em 1 hora de execução)

- **1 domínio**, **1 contrato** (`/api/v1`, OpenAPI), **5 stacks** executando sobre o **mesmo banco**:
  **PHP 8.4** (referência + SPA) · **Node/Express 5** · **Python/Flask** · **C#/ASP.NET Core 8** · **Java 21**
- **Domínio ampliado:** Funcionário, **Dependentes**, Departamento, Cargo, Usuário (ADMIN/RH/LEITOR), Auditoria.
- **Segurança:** login **JWT HS256**, senhas **PBKDF2-SHA256 (120k)**, RBAC (escrita só ADMIN/RH), soft delete restaurável.
- **Dashboard** com KPIs e 4 gráficos (Chart.js) + aniversariantes.
- **Mesmo teste de contrato (53 verificações) passando 53/53 nas 5 stacks.**
- **Oracle/PL/SQL** (packages, triggers, views, testes) + **MySQL 8** (DDL/triggers/views) como artefatos prontos para o ambiente do centro de tecnologia.

---

## 3. Arquitetura: um domínio, um contrato, N stacks

```mermaid
flowchart LR
  U[Usuário] --> SPA["SPA (JS puro + Bootstrap 5 + Chart.js)\nservida pelo PHP :8080"]
  SPA -->|"fetch /api/v1 + JWT"| API
  subgraph API["APIs — mesmo contrato, mesmo JWT, mesmo banco"]
    PHP["PHP 8.4 :8080"] ~~~ NODE["Node/Express :3001"] ~~~ FLASK["Flask :5000"] ~~~ NET[".NET 8 :5080"] ~~~ JAVA["Java 21 :7070"]
  end
  API --> DB[("SQLite compartilhado\ndata/empresa.sqlite\nviews + triggers de auditoria")]
  DB -.->|"mesma modelagem"| ORA[("Oracle 19c+/23ai\nPL/SQL: PKG_FUNCIONARIO\nPKG_DEPENDENTE + triggers")]
  DB -.-> MY[("MySQL 8\nDDL + triggers + views")]
```

- **Spec-first:** `spec/openapi.yaml` descreve tudo; `/docs` serve Swagger UI.
- **Paridade real:** `tests/contract_test.py` roda o mesmo roteiro em qualquer URL base.
- **Interoperabilidade:** o token vale em todas as stacks e o banco é o mesmo — a SPA troca de backend num select.

![Um contrato, 5 stacks, 1 banco](diagramas/multi-stack.gif)

---

## 4. Fluxo de uma requisição (ex.: incluir funcionário)

1. Usuário preenche o modal na SPA → validações no cliente (CPF, datas, e-mail, máscaras, CEP via ViaCEP).
2. `POST /api/v1/funcionarios` com `Authorization: Bearer <JWT>`.
3. A API escolhida (ex.: PHP) valida o token e o papel (`ADMIN`/`RH`), valida o payload (CPF, e-mail único, idade 16–100, admissão não futura, cargo × departamento).
4. `INSERT` no SQLite com matrícula temporária → `id` → `matrícula = 'F' + id(5 dígitos)`.
5. **Trigger** `trg_funcionarios_ai` grava `INSERT` + JSON na tabela `auditoria`.
6. Resposta `201 { funcionario, mensagem }` → SPA fecha o modal, dispara toast e recarrega a lista.
7. Qualquer outra stack (Node, Flask, .NET, Java) lê imediatamente o registro criado.

![Fluxo completo de uma requisição](diagramas/fluxo-requisicao.gif)

---

## 5. Do wireframe à tela real (o que melhoramos)

| Wireframe | Entrega |
|---|---|
| Campo `Nome` + `Consulta`/`Incluir` | Busca com **debounce** (nome, CPF com/sem máscara, e-mail, matrícula) + filtros de departamento, cargo e status + ordenação por coluna + paginação server-side |
| Checkbox “Selecionado” | Seleção por linha com barra de ações em lote (**excluir selecionados**, respeitando dependentes) |
| Listagem `Nome / Data Nascimento` | Avatar, matrícula, cargo/departamento, e-mail, idade, salário, status, nº de dependentes e ações (ver/editar/excluir) |
| Tela 3 `Incluir` | Modal completo: CPF validado, CEP→ViaCEP, salário sugerido pelo cargo, validação em tempo real e mensagens por campo |
| Tela 2 `Alterar`/`Excluir` | Detalhe com **dependentes (CRUD)** + **histórico de auditoria**; exclusão com confirmação e regra de bloqueio; **lixeira** com restauração |
| “Dependentes mais pra frente” | **Implementado:** relação 1:N, parentesco, PcD, estudante, CPF opcional, bloqueio de exclusão do funcionário com dependentes |
| — (novo) | **Dashboard** (KPIs + 4 gráficos), tema claro/escuro, exportar/importar CSV, auditoria, Swagger |

![Dependentes — relação 1:N na prática](diagramas/dependentes.gif)

---

## 6. Modelo de dados (resumo)

```mermaid
erDiagram
  DEPARTAMENTOS ||--o{ CARGOS : possui
  DEPARTAMENTOS ||--o{ FUNCIONARIOS : aloca
  CARGOS ||--o{ FUNCIONARIOS : ocupa
  FUNCIONARIOS ||--o{ DEPENDENTES : "1:N (ON DELETE CASCADE)"
  USUARIOS ||--o{ AUDITORIA : "usuário (via contexto)"
  FUNCIONARIOS ||--o{ AUDITORIA : "triggers I/U/D"
  DEPENDENTES ||--o{ AUDITORIA : "triggers I/U/D"
```

- **Funcionário:** matrícula, nome, CPF (único, validado), nascimento, e-mail (único), contatos, endereço, departamento, cargo, salário, admissão/demissão, status, observações, `excluido_em` (soft delete).
- **Dependente:** funcionário, nome, nascimento, parentesco, CPF opcional, PcD, estudante.
- **Auditoria:** tabela, registro, ação, JSON anterior/novo, usuário, data — alimentada por **triggers no banco** (funciona para qualquer stack).
- **Views:** `vw_funcionarios_completo` (join + idade + total de dependentes), `vw_headcount_departamento`, `vw_aniversariantes_mes`, `vw_faixa_etaria`.

![Modelo de dados ER — relacionamentos e triggers](diagramas/modelo-er.gif)

![Ciclo de vida do registro e regras de negócio](diagramas/ciclo-vida.gif)

---

## 7. Segurança e dados (LGPD)

- **JWT HS256** assinado com segredo compartilhado, expiração 2h; payload `sub, nome, email, papel, exp`.
- **Senhas:** PBKDF2-HMAC-SHA256, 120.000 iterações, salt aleatório por usuário; formato `pbkdf2_sha256$iter$salt$hash` implementado só com stdlib em todas as stacks.
- **RBAC:** `ADMIN` e `RH` escrevem; `LEITOR` só lê; auditoria restrita a ADMIN/RH.
- **Prepared statements** em todas as stacks (sem concatenação de entrada em SQL); ordenação por whitelist.
- **Dados 100% fictícios** (Faker + CPF gerado com dígitos válidos); CPF mascarado na UI; soft delete preserva histórico.
- *Limitação conhecida:* não há rate limiting/refresh token/CSRF (JWT em localStorage) — evoluções naturais.

---

## 8. PL/SQL: as regras também no banco (Oracle)

- **`PKG_FUNCIONARIO`**: `validar`, `inserir`, `alterar`, `excluir` (soft), `restaurar`, `excluir_definitivo`, `listar` (SYS_REFCURSOR), `cpf_valido`, `idade_em` e **`dashboard_json`** (`JSON_OBJECT`/`JSON_ARRAYAGG RETURNING CLOB`).
- **`PKG_DEPENDENTE`**: CRUD aninhado com validação de nascimento, parentesco, CPF e funcionário na lixeira.
- **Triggers:** IDs/matrícula automáticos; normalização de CPF/e-mail; **bloqueio de exclusão com dependentes** (`ORA-20010`); auditoria com JSON e `pkg_contexto.usuario_atual`.
- **Views** de relatório equivalentes às do SQLite + **seed** com os mesmos usuários/hashes + **`07_testes_plsql.sql`** (bloco anônimo com asserções `[PASS]/[FAIL]` e `ROLLBACK`).
- **Status:** escrito e revisado; **não executado** aqui (sem Oracle/Docker ativo). No centro de tecnologia é rodar os scripts na ordem do `db/oracle/README.md`.

---

## 9. As 5 stacks: o que muda entre elas

| | PHP 8.4 | Node 26 | Python 3.13 | C# / .NET 8 | Java 21 |
|---|---|---|---|---|---|
| HTTP | `php -S` + front controller | Express 5 | Flask | ASP.NET Core minimal API | `com.sun.net.httpserver` |
| Banco | PDO SQLite | `node:sqlite` nativo | `sqlite3` stdlib | Microsoft.Data.Sqlite | sqlite-jdbc |
| JSON | `json_encode` | `JSON.parse` | `json` | System.Text.Json | Gson |
| JWT/PBKDF2 | `hash_hmac`/`hash_pbkdf2` | `crypto` | `hmac`/`hashlib` | `HMACSHA256`/`Rfc2898` | `Mac`/`SecretKeyFactory` |
| Dependências externas | nenhuma | só `express` | só `flask` | só `Microsoft.Data.Sqlite` | 2 jars |
| Papel na entrega | **referência oficial + SPA + docs + CSV/ViaCEP** | paridade | paridade | paridade | paridade |

**Conclusão da comparação:** o contrato é a parte difícil; a linguagem vira detalhe de implementação (~200–450 linhas por stack). SQLite foi o denominador comum para rodar tudo sem servidor de banco.

---

## 10. Evidências (números da entrega)

- **5 stacks** no ar simultaneamente + **1 SPA** + **Swagger UI**.
- **`tests/contract_test.py`: 53 verificações × 5 stacks = 265 PASS** (health/CORS, auth/RBAC, validações 422, CPF, duplicidade, busca/filtros/ordenação, dependentes, bloqueio 409, lixeira/restore, dashboard, auditoria, 404).
- **`tests/cross_stack_test.py`: 21/21 PASS** — token emitido no PHP aceito nas 5 stacks; funcionário criado no Node lido no PHP/Flask/.NET/Java; dependente criado no Java bloqueia exclusão no Flask; removido no .NET; restaurado no .NET e confirmado no PHP.
- **Smoke da SPA (`tests/ui_smoke.js`, Edge headless via DevTools Protocol):** login, dashboard (6 KPIs, 4 gráficos), listagem (8 linhas, paginação), busca, seleção em lote, modal de detalhe com dependentes e auditoria — **0 erros JS**. Screenshots em `docs/screenshots/`.
- **1 banco compartilhado** (83 funcionários, 86 dependentes, 6 departamentos, 14 cargos, 3 usuários, 4 triggers de auditoria, 4 views).
- **3 artefatos de banco/infra:** MySQL 8 (`schema_mysql.sql`), Oracle PL/SQL (`db/oracle/*`, 7 arquivos), Docker Compose + GitHub Actions.
- **6 diagramas animados** (GIF + MP4 1280×720 em `docs/diagramas/`): fluxo da requisição, multi-stack, ciclo de vida, modelo ER, dependentes 1:N e pipeline CI + infra.

![Pipeline: GitHub Actions + Docker Compose](diagramas/pipeline-ci.gif)

---

## 11. O que a planilha de conhecimentos diz (e o que usamos)

`Conhecimentos_Gustavo_17-11-2026.ods`: **51 itens**, meta “mínimo conhecimento médio”.
Preenchidos: **18 itens** (15 iniciante; **Back, Java, Python = médio**); **33 zerados — incluindo PHP (0)**, a linguagem do exercício.

**Executado e testado nesta entrega (21 itens + SQLite):**
PHP, SQL, HTML, CSS, FRONT, JavaScript, AJAX, JSON, YAML, Git, Back, Node.js, Express.JS, Python, Flask, Java, .NET, C#, ASP.NET, Bootstrap, Chart.js, UML (documentado em Mermaid).

**Artefatos escritos (não executados aqui):** ORACLE + PL/SQL (packages/triggers/views/testes), MySQL, Docker, CI, OpenAPI, Figma-equivalente (design tokens CSS).

**Roadmap explícito (não feito em 1h):** Laravel, CodeIgniter 3/4, PHPCAKE, Drupal, Django, Quarkus, PostgreSQL, MongoDB, Redis, SQL Server, React, React Native, Flutter/Dart, AndroidStudio, Tailwind, dataTables, jQuery, Postman/Insomnia, OpenShift, Linux, Photoshop, C, C++, ASP clássico, ReactOS. → Detalhamento item a item em `docs/cobertura-conhecimentos.md`.

> **Mensagem:** em 1 hora foi possível cobrir com evidência real ~21 dos 51 itens; a planilha deixa de ser “quanto sei” e passa a ser um **mapa de expansão** com caminho claro (o mesmo contrato já existe para plugar Laravel, Django, React etc.).

---

## 12. O que veio das VMs do centro de tecnologia

Fotos de 25/11/2026 (`SRVPRODDEV06`, Windows Server 2019, 2× Xeon Silver 4214R, 32 GB):

- **Usado diretamente da VM:** PHP/Laragon/Composer, MySQL 8 + HeidiSQL/DBeaver (base do MySQL), SQL Server LocalDB + SSMS + Azure Data Studio (destino do `.NET`), Java 21 + Tomcat 10.1 + IntelliJ IDEA, Visual Studio 2022 + .NET SDK 8, Node.js, Python Launcher, Android Studio (roadmap mobile), Docker Desktop (compose pronto), Git, Chrome/Firefox, LibreOffice, WinSCP/FileZilla (deploy SFTP no roadmap).
- **Não havia na VM e foram usados/obtidos:** SQLite (já embutido em PHP/Python/Node), Express/Flask/Gson/sqlite-jdbc (via gerenciadores), Faker (seed).
- **Não havia e ficaram no roadmap:** PostgreSQL, MongoDB, Redis, Oracle (instalado no centro, não na imagem), Flutter, Figma, Postman/Insomnia, VS Code.

---

## 13. Decisões e trade-offs (ADRs resumidos)

| Decisão | Por quê | Custo/limite |
|---|---|---|
| **SQLite compartilhado** em vez de 5 bancos | Rodar tudo em 1h sem servidor, e provar interoperabilidade real | Não exercita dialetos; concorrência de escrita limitada (ok para demo) |
| **PHP puro (sem framework)** como referência | É a entrega pedida e mostra domínio da linguagem; zero instalação | Mais linhas que Laravel/Filament |
| **JWT HS256 + PBKDF2 só com stdlib** | Funciona idêntico em 5 linguagens sem dependências | Sem refresh token/revogação |
| **Triggers de auditoria no banco** | Auditoria automática para qualquer stack | Usuário real depende de contexto (no Oracle, `pkg_contexto`; no SQLite, `'sistema'`) |
| **SPA em JS puro + CDN** | SPA rica sem build/npm no front; CDN dispensa bundler | Sem SSR/typed client; React fica no roadmap |
| **Só 2 jars no Java / 1 pacote por stack** | Minimiza instalações e falhas de rede na 1h | Não usa frameworks (Quarkus/Spring) |
| **Oracle/MySQL/Docker como artefatos** | Sem instância/Docker ativo na máquina | Precisam ser executados no centro para valer como “usado” |

---

## 14. Limitações e riscos (transparência)

- Oracle PL/SQL, MySQL e Docker/CI foram escritos, **não executados** nesta máquina.
- Sem testes unitários por stack nem E2E de UI (a garantia é o contrato + smoke).
- Importação/exportação CSV e ViaCEP são extras da stack PHP.
- O teste de contrato cria/soft-deleta registros “TESTE CONTRATO” (limpar com `python scripts/seed.py` para regenerar o banco).
- Produção exigiria: HTTPS, segredos em vault, rate limiting, refresh token, logs estruturados, migrações versionadas, observabilidade.

---

## 15. Próximos passos (roadmap de 2ª onda)

1. **Laravel + Filament** (`make:filament-resource --generate`) e **Django admin** — CRUD administrativo quase instantâneo.
2. **React + Tailwind** consumindo o mesmo contrato; **React Native/Flutter** no emulador Android da VM.
3. **PostgreSQL/MongoDB/Redis** via Docker Compose; **SQL Server** no `.NET`; **Oracle** com as APIs chamando `PKG_FUNCIONARIO` via ORDS.
4. **OpenAPI Generator** para clients tipados + **Postman/Newman** no CI; **OpenShift** (manifests + Developer Sandbox).
5. **Testes:** unitários por stack, E2E Playwright, carga (k6) e mutação de contrato.

---

## 16. Demo (roteiro de 3 minutos)

1. Abrir `http://127.0.0.1:8080` → login **ADMIN** (ou RH/LEITOR para mostrar RBAC).
2. **Dashboard**: KPIs e gráficos.
3. **Funcionários**: buscar “Silva”, filtrar por departamento/status, ordenar por salário, selecionar 2 linhas (checkbox), tentar excluir em lote (um com dependentes é bloqueado).
4. **Ver** um funcionário → adicionar/editar/remover dependente → mostrar **histórico de auditoria** sendo alimentado.
5. **Incluir** funcionário com CEP→ViaCEP; tentar CPF inválido/duplicado (erros por campo).
6. **Excluir** (lixeira) → **Lixeira** → restaurar.
7. Na sidebar, trocar **Backend** para **Node → Flask → .NET → Java** e repetir uma busca: mesma tela, mesmos dados.
8. `http://127.0.0.1:8080/docs` → Swagger UI do contrato.
9. Rodar `scripts/run_contract_tests.ps1` → 53/53 nas 5 stacks.
10. Mostrar `db/oracle/` (packages/triggers/testes) e `spec/schema_mysql.sql`.

---

## 17. Fechamento

- **O exercício** (CRUD PHP de 3 telas) está entregue e superado: **PHP puro impecável** + 4 stacks equivalentes + SPA completa.
- **A planilha de conhecimentos** virou mapa de cobertura, não vitrine: 21 itens com evidência executada, ~6 artefatos prontos, o resto com caminho definido.
- **A VM** foi inventariada e mapeada para a stack; o que faltava foi instalado ou contornado com SQLite/CDN.
- **Aprendizado por engenharia reversa:** cada pasta é pequena (200–450 linhas), legível, com README e testes — dá para estudar stack por stack.

**Obrigado! Perguntas?**
