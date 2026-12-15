# funcionarios-lab · CRUD de Funcionários

> **Um domínio, um contrato, N stacks.** O exercício original (3 telas de papel: listagem, inclusão e alteração/exclusão de Funcionário, em PHP) virou um laboratório de entrega: um CRUD corporativo de **Funcionários + Dependentes + Dashboard + Auditoria + Autenticação JWT/RBAC**, implementado em **5 stacks diferentes** sobre o **mesmo banco SQLite**, validado pela **mesma suíte de contrato**, com versões do banco para **MySQL** e **Oracle/PL/SQL**.

<p align="center">
  <img alt="stacks" src="https://img.shields.io/badge/API-PHP%208.4%20%C2%B7%20Node%2FExpress%20%C2%B7%20Flask%20%C2%B7%20ASP.NET%208%20%C2%B7%20Java%2021-4f46e5">
  <img alt="db" src="https://img.shields.io/badge/DB-SQLite%20compartilhado%20%C2%B7%20MySQL%20%C2%B7%20Oracle%20PL%2FSQL-0ea5e9">
  <img alt="contract" src="https://img.shields.io/badge/contrato-53%2F53%20em%20cada%20stack-22c55e">
</p>

## Em 30 segundos

```powershell
# na raiz do repositório
powershell -ExecutionPolicy Bypass -File scripts/start-all.ps1 -Seed   # sobe as 5 APIs + SPA
# abra http://127.0.0.1:8080  →  login: admin@empresa.local / Admin@123
# rode o mesmo teste de contrato nas 5 stacks:
powershell -ExecutionPolicy Bypass -File scripts/run_contract_tests.ps1
# extra: interoperabilidade entre stacks (cria no Node, lê no PHP/Flask/.NET/Java, etc.)
python tests/cross_stack_test.py
# pare tudo:
powershell -ExecutionPolicy Bypass -File scripts/stop-all.ps1
```

![Dashboard](docs/screenshots/dashboard.png)
![Detalhe com dependentes e auditoria](docs/screenshots/detalhe-dependentes.png)

Na barra lateral da SPA há um seletor **“Backend (mesmo contrato)”**: troque entre PHP, Node, Flask, .NET e Java e continue navegando — mesma tela, mesmos dados, contrato idêntico.

## O que está funcionando (executado e testado nesta máquina)

| Stack | Pasta | Porta | Tecnologias | Teste de contrato |
|---|---|---|---|---|
| **PHP 8.4** (referência oficial) | `apis/php` | 8080 | PHP puro + PDO SQLite, JWT HS256 próprio, SPA em JS puro + Bootstrap 5 + Chart.js, Swagger UI | **53/53** |
| **Node.js** | `apis/node` | 3001 | Express 5 + `node:sqlite` nativo, JWT via `crypto` | **53/53** |
| **Python** | `apis/python-flask` | 5000 | Flask + `sqlite3` stdlib, HMAC/PBKDF2 via stdlib | **53/53** |
| **C#** | `apis/dotnet` | 5080 | ASP.NET Core 8 Minimal API + Microsoft.Data.Sqlite | **53/53** |
| **Java 21** | `apis/java` | 7070 | `com.sun.net.httpserver` + sqlite-jdbc + Gson (sem framework) | **53/53** |

Os 5 backends leem/escrevem o **mesmo arquivo** `data/empresa.sqlite` (**84 funcionários** — 4 na lixeira —, **89 dependentes**, 6 departamentos, 14 cargos, 3 usuários, 6 triggers de auditoria, 4 views). O token JWT é aceito por qualquer stack (mesmo segredo) — por isso o seletor de backend funciona sem novo login.

### Versões de banco (artefatos)

| Banco | Arquivo | Situação |
|---|---|---|
| SQLite (principal, compartilhado) | `spec/schema.sqlite.sql` + `scripts/seed.py` | **Executado** (base de todas as stacks) |
| MySQL 8 | `spec/schema_mysql.sql` | DDL + triggers + views escritos; **não executado** (sem servidor MySQL local; pronto para o Laragon/XAMPP da VM) |
| Oracle 19c+/23ai + **PL/SQL** | `db/oracle/*.sql` (schema, `PKG_FUNCIONARIO`, `PKG_DEPENDENTE`, triggers de auditoria/bloqueio, views, seed, testes com asserções) | Escrito e revisado; **não executado** (sem Oracle/Docker rodando aqui). Rode no ambiente do centro de tecnologia — ver `db/oracle/README.md` |

> Transparência: Docker Desktop existe na máquina mas o daemon estava parado; por isso `infra/docker-compose.yml`, Dockerfiles/CI e o compose do Oracle são **artefatos prontos**, não executados nesta entrega.

## Funcionalidades (além do wireframe original)

**Domínio:** Funcionário (matrícula automática `F00000`, CPF validado por dígito verificador, e-mail único, data de nascimento com idade 16–100, endereço com CEP/ViaCEP, departamento, cargo compatível com o departamento, salário, admissão, status, observações, soft delete) · Dependente (parentesco, CPF opcional validado, PcD, estudante) · Departamento · Cargo · Usuário (ADMIN, RH, LEITOR) · Auditoria.

**Regras de negócio:** não excluir funcionário com dependentes (409) · editar item da lixeira bloqueado (409) · restaurar da lixeira · cargo precisa pertencer ao departamento · CPF/e-mail únicos mesmo com registros na lixeira · dependente com nascimento não futuro.

**API REST `/api/v1`:** login JWT (PBKDF2-SHA256 120k iterações), RBAC (escrita só ADMIN/RH), paginação, busca (nome/CPF com ou sem máscara/e-mail/matrícula), filtros (departamento, cargo, status, faixa etária), ordenação, soft delete/restore, dependentes aninhados, dashboard agregado, auditoria por triggers — documentada em `spec/openapi.yaml` e servida em `/docs`.

**SPA (stack PHP):** login com credenciais de demonstração, dashboard com 6 KPIs + 4 gráficos (Chart.js), listagem com filtros/ordenação/paginação/seleção em lote (checkbox — como no wireframe, “Selecionado”), modal de inclusão/edição com validação e máscaras, CEP → ViaCEP, modal de detalhe com **dependentes (CRUD completo)** e **histórico de auditoria**, lixeira com restauração, auditoria, tema claro/escuro, toasts, estados de carregando/vazio/erro. Extras da stack de referência: exportar CSV, importar CSV (com relatório de erros) e modelo CSV.

## Diagramas animados (GIFs + MP4)

Gerados de forma reproduzível por `tools/animacao/build_all.ps1` (cena determinística em HTML/SVG → captura quadro a quadro no Edge headless via DevTools Protocol → GIF com Pillow e MP4 H.264 via ffmpeg do `imageio-ffmpeg`). Cada diagrama também está disponível em **MP4** (vídeo de 1280×720 a 15 fps, para baixar e usar na apresentação offline):

`docs/diagramas/` → `fluxo-requisicao.mp4` · `multi-stack.mp4` · `ciclo-vida.mp4` · `modelo-er.mp4` · `dependentes.mp4` · `pipeline-ci.mp4`

### 1. Fluxo completo de uma requisição — `POST /api/v1/funcionarios`

![Fluxo completo de uma requisição](docs/diagramas/fluxo-requisicao.gif)

### 2. Um contrato, 5 stacks, 1 banco

![Um contrato, 5 stacks, 1 banco](docs/diagramas/multi-stack.gif)

### 3. Ciclo de vida do registro e regras de negócio

![Ciclo de vida do registro](docs/diagramas/ciclo-vida.gif)

### 4. Modelo de dados (ER) — relacionamentos e triggers acendendo

![Modelo de dados ER](docs/diagramas/modelo-er.gif)

### 5. Dependentes — relação 1 : N na prática

![Dependentes — relação 1:N](docs/diagramas/dependentes.gif)

### 6. Pipeline: GitHub Actions (CI) + Docker Compose (infra)

![Pipeline CI + infra](docs/diagramas/pipeline-ci.gif)

## Estrutura do repositório

```
funcionarios-lab/
├─ apis/
│  ├─ php/            # stack de referência: API + SPA + /docs (Swagger UI)
│  ├─ node/           # Express 5 + node:sqlite
│  ├─ python-flask/   # Flask + sqlite3
│  ├─ dotnet/         # ASP.NET Core 8 minimal API
│  └─ java/           # Java 21 + HttpServer + sqlite-jdbc + Gson
├─ spec/
│  ├─ openapi.yaml    # contrato único (fonte da verdade)
│  ├─ schema.sqlite.sql / schema_mysql.sql
├─ db/oracle/         # DDL + PL/SQL (packages, triggers, views, seed, testes)
├─ scripts/           # seed.py (Faker), start-all.ps1, stop-all.ps1, run_contract_tests.ps1
├─ tests/
│  ├─ contract_test.py   # 53 verificações rodando contra qualquer stack
│  ├─ cross_stack_test.py # 21 verificações de interoperabilidade entre stacks (banco + JWT)
│  └─ ui_smoke.js        # smoke da SPA via Edge headless/DevTools Protocol (login, dashboard, lista, busca, seleção, detalhe)
├─ infra/             # docker-compose.yml (MySQL, Postgres, Mongo, Redis, Oracle) + init
├─ docs/              # apresentacao.md, arquitetura.md, dominio.md, cobertura-conhecimentos.md, ambiente-vm.md
│  ├─ diagramas/      # 6 diagramas animados: *.gif (README/docs) e *.mp4 (vídeo H.264)
│  └─ screenshots/    # dashboard.png, detalhe-dependentes.png
├─ tools/animacao/    # animacao.html + capture.js + build_gifs.py + build_mp4.py + build_all.ps1 (gera GIFs e MP4s)
├─ .github/workflows/ci.yml # matriz: sobe as 5 stacks e roda o contrato
└─ data/empresa.sqlite # gerado pelo seed (ignorado no git)
```

## Credenciais (dados 100% fictícios — LGPD)

| Perfil | E-mail | Senha | Pode |
|---|---|---|---|
| ADMIN | `admin@empresa.local` | `Admin@123` | tudo |
| RH | `rh@empresa.local` | `Rh@12345` | ler + escrever, auditoria |
| LEITOR | `leitor@empresa.local` | `Leitor@123` | somente leitura |

## Documentação

- **`docs/apresentacao.md`** — roteiro de slides (markdown, separado por `---`) para a apresentação.
- **`docs/arquitetura.md`** — decisões, fluxo de uma requisição, por que cada peça existe, comparativo das stacks.
- **`docs/dominio.md`** — modelo de dados (Mermaid), regras de negócio, mapa wireframe → telas melhoradas.
- **`docs/cobertura-conhecimentos.md`** — os 51 itens da planilha `Conhecimentos_Gustavo` item a item (executado / artefato / roadmap) + mapa das ferramentas da VM.
- **`docs/ambiente-vm.md`** — inventário das 5 fotos da VM e o que foi usado/instalado.

## Limitações

- Laravel, Django, React (SPA própria), React Native/Flutter, Tailwind, DataTables/jQuery, Quarkus, PostgreSQL, MongoDB, Redis, SQL Server, Docker em execução, OpenShift, Figma/Photoshop, Postman/Insomnia → estão no **roadmap** da matriz de cobertura, não foram executados.
- Oracle/PL/SQL, MySQL e compose/CI: **artefatos escritos, não executados** nesta máquina (sem Oracle/MySQL/Docker ativos).
- A importação/exportação CSV e o ViaCEP são extras da stack PHP (nas demais o botão avisa que é extra da referência).
- Sem testes unitários por stack nem testes E2E de UI; a garantia funcional é o teste de contrato (53 verificações × 5 stacks) + smoke da SPA.
