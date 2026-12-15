# Domínio, regras e mapa wireframe → entrega · funcionarios-lab

## 1. Wireframe original (3 folhas de papel)

| Folha | Conteúdo lido |
|---|---|
| **Tela 1** | Título **Funcionário**. Campo `Nome:` + botões `Consulta` e `Incluir` (à direita, empilhados). Lista com colunas `Nome` e `Data Nascimento`; linhas com checkbox à direita; a 1ª linha tem checkbox marcado com X e anotação “Selecionado” (exemplo de linha selecionada). |
| **Tela 2** | Título `Consulta Funcionário` com **"Consulta" riscado** e `Alterar` escrito embaixo → **Alterar Funcionário**. Campos `Nome:`, `Data Nascimento:`, `E-mail:`. Botões `Alterar` (esq.) e `Excluir` (dir.). |
| **Tela 3** | Título **Incluir Funcionário**. Campos `Nome:`, `Data Nascimento:`, `E-mail:`. Botão `Incluir`. |

Ambiguidades resolvidas: o checkbox da Tela 1 é seleção de linha (única ou múltipla → adotamos múltipla com ações em lote); `Consulta` abre o detalhe (Tela 2 em modo leitura/edição); o campo `Nome` virou busca (nome, CPF, e-mail, matrícula) com filtros adicionais; e-mail entrou também na listagem/detalhe.

## 2. Entidades e regras de negócio

### Funcionário
- Campos obrigatórios: `nome` (≥ 3), `cpf` (11 dígitos, **dígito verificador válido**, único), `data_nascimento` (não futura, **idade 16–100**), `email` (formato válido, único, minúsculo), `departamento_id` (existente), `cargo_id` (existente **e pertencente ao departamento**), `salario` (≥ 0), `data_admissao` (não futura), `status` ∈ {ATIVO, FERIAS, AFASTADO, DESLIGADO}.
- Campos opcionais: telefone, celular, CEP (8 dígitos), logradouro, número, complemento, bairro, cidade, UF (2 letras), observações.
- **Matrícula** gerada automaticamente `F` + id com 5 dígitos (`F00042`).
- `status = DESLIGADO` preenche `data_demissao` (hoje, se vazia); outros status limpam `data_demissao`.
- **Exclusão** = *soft delete* (`excluido_em`): some da listagem padrão, vai para a **Lixeira**, pode ser restaurada. É **bloqueada (409)** se o funcionário possuir dependentes. Editar item na lixeira → **409**. Excluir de novo → **404**.
- **Unicidade** de CPF/e-mail considera também registros na lixeira.

### Dependente (1 funcionário → N dependentes)
- Obrigatórios: `nome` (≥ 2), `data_nascimento` (não futura, até 110 anos), `parentesco` ∈ {FILHO, FILHA, CONJUGE, COMPANHEIRO, ENTEADO, ENTEADA, PAI, MAE, OUTRO}.
- Opcionais: `cpf` (se informado, válido e único entre dependentes), `deficiente` (PcD, 0/1), `estudante` (0/1).
- Não é possível criar dependente para funcionário na lixeira (**409**). `ON DELETE CASCADE` no banco; na API o funcionário com dependentes nem chega a ser excluído (regra de negócio).
- CRUD aninhado: `GET/POST /funcionarios/{id}/dependentes`, `PUT/DELETE /dependentes/{id}`.

### Departamento / Cargo / Usuário
- Departamento: nome, sigla, centro de custo. Cargo: título, nível (JUNIOR/PLENO/SENIOR/ESPECIALISTA/GESTOR), faixa salarial, departamento.
- Usuário: ADMIN (tudo), RH (ler+escrever+auditoria), LEITOR (somente leitura; auditoria → 403).

### Auditoria
- Triggers no banco registram `INSERT`, `UPDATE` e `DELETE` de `funcionarios` e `dependentes` com JSON de antes/depois.
- Soft delete e restore aparecem como `UPDATE` com `excluido_em` alterado; o histórico do detalhe mostra a linha do tempo.

## 3. Listagem: filtros e parâmetros da API

`GET /api/v1/funcionarios`

| Parâmetro | Efeito |
|---|---|
| `busca` | LIKE em nome, e-mail, matrícula e CPF (normalizado para dígitos, então aceita `123.456.789-00` ou `12345678900`) |
| `departamento_id`, `cargo_id`, `status` | filtros exatos |
| `idade_min`, `idade_max` | faixa etária sobre a coluna calculada `idade` |
| `excluidos=1` | somente lixeira (padrão: somente ativos não excluídos) |
| `ordenar` + `ordem` | whitelist: nome, data_nascimento, idade, salario, data_admissao, status, id, matricula |
| `pagina`, `por_pagina` | paginação server-side (máx. 100) → `{ dados, paginacao:{pagina, por_pagina, total, total_paginas} }` |

## 4. Dashboard (`GET /api/v1/dashboard`)

Resposta (mesmas chaves em todas as stacks):
`total_funcionarios`, `ativos`, `ferias`, `afastados`, `desligados`, `excluidos`, `total_dependentes`, `idade_media`, `salario_medio`, `aniversariantes_mes[]`, `por_departamento[]` (qtd + salário médio), `por_cargo[]`, `por_status[]`, `por_faixa_etaria[]` (18-24, 25-34, 35-44, 45-54, 55+), `admissoes_por_mes[]` (últimos 12 meses).

Invariante verificada pelo teste de contrato: `total_funcionarios == ativos + ferias + afastados + desligados == Σ por_status`.

## 5. Mapa wireframe → tela real

| Wireframe | Implementação na SPA | Onde no código |
|---|---|---|
| Título + `Nome` + `Consulta`/`Incluir` | Topbar + toolbar de filtros + botão `Incluir funcionário` | `renderFuncionarios` (app.js) |
| Lista `Nome / Data Nascimento` + checkbox | Tabela com avatar, nome/matrícula/cargo/depto/e-mail, nascimento+idade, salário, admissão, status, dependentes, checkbox, ações | `renderTabelaFuncionarios` |
| “Selecionado” (1ª linha) | Seleção múltipla persistente + barra “N selecionados” + excluir em lote com bloqueio individual | `updateSelectionBar`, `excluirSelecionados` |
| Tela 2 (`Alterar`/`Excluir`) | Modal **Detalhes** (dados + dependentes + histórico) e botão “Editar funcionário” abre o modal de edição; excluir com confirmação | `openDetail`, `openFuncionarioModal`, `excluirFuncionario` |
| Tela 3 (`Incluir`) | Mesmo modal em modo criação, com validação por campo, máscaras, CEP→ViaCEP e salário mínimo do cargo | `submitFuncionario`, `buscarCep` |
| Dependentes (evolução) | Card no detalhe com CRUD completo + badges PcD/Estudante/CPF | `renderDetalhe`, `openDependenteModal`, `submitDependente` |
| — | Dashboard, Lixeira, Auditoria, tema claro/escuro, export/import CSV, Swagger | `renderDashboard`, `renderLixeira`, `renderAuditoria` |

## 6. Máquina de estados do registro

```
                 criar                 editar              excluir (sem dependentes)
  (inexistente) ───────▶ ATIVO/FERIAS/AFASTADO/DESLIGADO ───────────────▶ NA LIXEIRA
                              ▲   │                                            │
                              │   └─ editar (bloqueado 409 se estiver na lixeira)
                              └──────────────── restaurar ◀───────────────────┘
  excluir com dependentes → 409 (permanece)
```

## 7. Seed (dados fictícios)

- 6 departamentos · 14 cargos · **84 funcionários** (4 na lixeira; mix de ATIVO/FERIAS/AFASTADO/DESLIGADO; admissões nos últimos 4 anos) · **89 dependentes** · 3 usuários · auditoria inicial gerada pelos triggers do seed.
- `python scripts/seed.py` recria `data/empresa.sqlite` de forma determinística (seed 42) — apague e rode de novo para limpar dados de teste.
