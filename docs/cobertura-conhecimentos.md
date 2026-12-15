# Cobertura dos 51 conhecimentos × entrega · funcionarios-lab

Fonte: `Conhecimentos_Gustavo_17-11-2026.ods` (planilha de 51 itens, meta “mínimo conhecimento médio”).
Nota original do Gustavo: **18 itens preenchidos** (15 como 1/iniciante; `Back`, `Java`, `Python` como 2/médio — digitados na coluna INICIANTE, por isso o resumo da planilha mostra 21/0/0) e **33 zerados**, incluindo **PHP = 0**, a linguagem do exercício.

**Legenda desta entrega:**
- ✅ **Executado** — rodou nesta máquina e foi validado (teste de contrato 53/53 ou evidência direta).
- 🧩 **Artefato** — código/configuração escrito e revisado, porém **não executado** aqui (sem Oracle/MySQL/Docker ativo, ou login GitHub pendente).
- 🗺️ **Roadmap** — não feito nesta entrega de 1h; caminho indicado.
- ⛔ **Fora de escopo** — pouco aderente ao exercício.

**Placar:** ✅ 21 itens da planilha (+ SQLite, que não está nela) · 🧩 4 · 🗺️ 23 · ⛔ 3 → 51.

## Tabela item a item

| # | Conhecimento (planilha) | Nível atual | Status | Onde / evidência | Observação |
|---:|---|---:|---|---|---|
| 1 | .NET | 0 | ✅ | `apis/dotnet` (ASP.NET Core 8 minimal API, 53/53) | SDK 8.0.428 |
| 2 | AJAX | 0 | ✅ | `apis/php/public/assets/app.js` (fetch assíncrono, debounce, atualização sem reload) | |
| 3 | AndroidStudio (básico) | 1 | 🗺️ | Emulador Android + IntelliJ na VM | Destino do app mobile (React Native/Flutter) |
| 4 | ASP | 0 | ⛔ | — | Tecnologia legada; não agrega ao exercício |
| 5 | ASP.NET | 0 | ✅ | `apis/dotnet` (ASP.NET Core) | “ASP.NET” clássico não; Core sim |
| 6 | Back | 2 | ✅ | Arquitetura REST + validação + JWT/RBAC em 5 stacks | Documentado em `docs/arquitetura.md` |
| 7 | Banco de Dados PostgreSQL | 0 | 🗺️ | `infra/docker-compose.yml` (serviço `postgres` pronto) | Falta executar Docker e uma stack sobre Postgres |
| 8 | Banco de Dados: MySQL | 1 | 🧩 | `spec/schema_mysql.sql` (DDL, triggers JSON, views) | Rodar no Laragon/XAMPP + HeidiSQL/DBeaver da VM |
| 9 | Banco de Dados: ORACLE | 0 | 🧩 | `db/oracle/` — `PKG_FUNCIONARIO`, `PKG_DEPENDENTE`, triggers, views, seed, `07_testes_plsql.sql` | **PL/SQL completo**, pronto para o ambiente do centro; não executado aqui |
| 10 | Banco de Dados: SQL | 1 | ✅ | `spec/schema.sqlite.sql` + queries em todas as stacks (joins, views, subqueries, agregações, triggers, índices, transactions) | |
| 11 | BOOTSTRAP | 1 | ✅ | Bootstrap 5.3 (CDN) em toda a SPA: layout, modais, toasts, badges, tema claro/escuro | |
| 12 | C | 1 | ⛔/🗺️ | — | Caberia só como CLI de importação; fora do núcleo |
| 13 | C# | 0 | ✅ | `apis/dotnet/Program.cs` | |
| 14 | C++ | 0 | ⛔ | — | Sem aderência |
| 15 | Chart.js Gráficos Javascript (dashboard) | 0 | ✅ | 4 gráficos no dashboard (barras por departamento, doughnut status, linha admissões, faixa etária) | |
| 16 | CSS | 1 | ✅ | `apis/php/public/assets/styles.css` (variáveis, tema escuro, layout sidebar/KPIs/timeline) | |
| 17 | dataTables | 0 | 🗺️ | Tabela própria com busca/filtros/ordenação/paginação server-side | Trocar por DataTables.js quando jQuery entrar |
| 18 | Django | 0 | 🗺️ | Django já instalado via pip; **não implementado** | Próximo passo rápido: admin + inlines de Dependentes |
| 19 | Docker Desktop | 0 | 🧩 | `infra/docker-compose.yml` (MySQL, Postgres, Mongo, Redis, perfil Oracle), `infra/mysql-init/`, CI em `.github/workflows/ci.yml` | Daemon estava parado nesta máquina; não executado |
| 20 | DRUPAL | 0 | ⛔/🗺️ | — | CMS; paradigma distante do CRUD |
| 21 | Express.JS | 0 | ✅ | `apis/node/server.js` (Express 5 + `node:sqlite`, 53/53) | |
| 22 | FIGMA | 0 | 🗺️ | Design tokens em CSS (`:root`); wireframes de papel como referência | Refazer as 3 telas + fluxo no Figma |
| 23 | Flask | 0 | ✅ | `apis/python-flask/app.py` (Flask + sqlite3, 53/53) | |
| 24 | Flutter com Dart (mobile) | 0 | 🗺️ | — | Escolher entre React Native ou Flutter para o mobile |
| 25 | Frameworks: Codeigniter 3 | 0 | 🗺️ | — | Legado; só leitura comparativa |
| 26 | Frameworks: Codeigniter 4 | 0 | 🗺️ | — | Candidato PHP pós-Laravel |
| 27 | Frameworks: Laravel | 0 | 🗺️ | — | Composer 2.11 disponível; Filament geraria admin em minutos |
| 28 | FRONT | 1 | ✅ | SPA completa (login, dashboard, CRUD, dependentes, lixeira, auditoria) | |
| 29 | Git | 1 | ✅ | Repositório local com commits e `.gitignore` | Push para GitHub depende de `gh auth login` |
| 30 | HTML | 1 | ✅ | `apis/php/public/app.html` (semântico, labels, aria, 5 modais) | |
| 31 | INSOMNIA - API Rest | 0 | 🗺️ | `spec/openapi.yaml` + Swagger UI em `/docs`; suíte `tests/contract_test.py` | Importar o OpenAPI no Insomnia/Postman |
| 32 | Java | 2 | ✅ | `apis/java/Api.java` (Java 21, HttpServer, sqlite-jdbc, Gson, 53/53) | Sem Maven/Gradle (2 jars) |
| 33 | JavaScript (planilha: “JavasScript”) | 1 | ✅ | `app.js` (~800 linhas: router, estado, fetch, validação, gráficos, CSV) | |
| 34 | JQUERY 3.0 | 0 | 🗺️ | SPA usa `fetch` puro | Entra junto com DataTables |
| 35 | JSON / YALM | 1 | ✅ | Payloads JSON em todas as APIs; YAML em `spec/openapi.yaml`, compose e CI | |
| 36 | Linux | 1 | 🗺️ | Ambiente atual é Windows; CI roda em `ubuntu-latest` (artefato) | Containers/WSL/SFTP na VM |
| 37 | MongoDB | 0 | 🗺️ | Serviço `mongo` no compose | Modelo documental (dependentes aninhados) como comparativo |
| 38 | OpenShift Container Platform | 0 | 🗺️ | — | Manifests + Red Hat Developer Sandbox |
| 39 | PHOTOSHOP | 0 | 🗺️ | — | Uso pontual (logo/favicon/banner) |
| 40 | PHP | **0** | ✅ | `apis/php` — **stack de referência oficial**, PHP 8.4 puro + PDO + SPA, 53/53 | Maior lacuna da planilha, coberta primeiro |
| 41 | PHPCAKE | 0 | 🗺️ | — | Fora da primeira onda |
| 42 | Postman - API Rest | 1 | 🧩 | `spec/openapi.yaml` + Swagger UI (`/docs`); `tests/contract_test.py` (53 checks, stdlib) | Coleção Postman não foi gerada; OpenAPI importa direto |
| 43 | Python | 2 | ✅ | `apis/python-flask` + `scripts/seed.py` (Faker) + `tests/contract_test.py` | |
| 44 | Quarkus com Java para Web | 0 | 🗺️ | Java “puro” via HttpServer entregue | Quarkus exige Maven/Gradle (baixar wrapper) |
| 45 | React | 1 | 🗺️ | SPA atual é JS puro | Próxima SPA pode ser React + Tailwind no mesmo contrato |
| 46 | React Native | 0 | 🗺️ | — | App mobile consumindo `/api/v1` |
| 47 | ReactOs | 0 | ⛔ | — | Sistema operacional; não se aplica |
| 48 | Redis | 0 | 🗺️ | Serviço `redis` no compose | Cache da listagem, rate limit de login, blacklist de JWT |
| 49 | SQL Server | 0 | 🗺️ | LocalDB + SSMS 19.3 + Azure Data Studio na VM | Trocar SQLite por SQL Server na stack .NET |
| 50 | TailwindCss | 0 | 🗺️ | — | Alternativa de UI para a SPA React |
| 51 | UML 2.0 e 3.0 | 1 | ✅ | Diagramas Mermaid (ER, sequência, fluxo, estados) em `docs/` | |

## Leitura estratégica

- **O que a planilha dizia:** 3 itens em nível médio (`Back`, `Java`, `Python`), 15 iniciantes, 0 experientes, **PHP zerado** — justamente a linguagem do exercício.
- **O que a entrega fez:** atacou o zero mais crítico (**PHP**, stack de referência completa), usou as forças (**Java**, **Python**, **Back**) para produzir stacks equivalentes rapidamente, e transformou os itens “de front” mais baratos em realidade (**HTML, CSS, JavaScript, AJAX, JSON, Bootstrap, Chart.js**).
- **O que foi preparado para o ecossistema do centro:** **PL/SQL/Oracle** como cidadão de primeira classe (`db/oracle/`) e **MySQL** com DDL/triggers/views — os dois bancos que eles usam.
- **O que fica como expansão:** frameworks web (Laravel, Django, CodeIgniter, Quarkus), SPA React/Tailwind/DataTables/jQuery, mobile, bancos não relacionais/cache, containers em execução e OpenShift. Todos plugáveis no mesmo contrato e banco.
- **Sugestão de reavaliação da planilha após a apresentação:** promover para **médio** os itens ✅ em que você conseguir reproduzir o debug/alterar o código sem consulta (PHP, SQL, Git, JavaScript, Python, Java, C#, Flask, Express, ASP.NET); manter **iniciante** os que só foram lidos; e usar os 🧩/🗺️ como plano de estudo dirigido (1 item = 1 branch/PR no mesmo repo).
