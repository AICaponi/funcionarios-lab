# Diagramas animados (GIFs + MP4)

Gera os 6 diagramas animados em `docs/diagramas/` — cada cena sai em **GIF** (para embutir no README/docs) e **MP4 H.264** 1280×720 a 15 fps (para baixar e usar na apresentação offline).

| # | Cena (`?scene=`) | Arquivos | O que mostra |
|---|---|---|---|
| 1 | `fluxo` | `fluxo-requisicao.gif` · `.mp4` | Fluxo técnico completo de `POST /api/v1/funcionarios`: SPA → HTTP/JWT → front controller → auth/RBAC → validação → PDO/SQLite → trigger de auditoria → resposta/UI. 8 etapas com código, SQL e status HTTP. |
| 2 | `stacks` | `multi-stack.gif` · `.mp4` | A mesma SPA alternando entre PHP, Node, Flask, .NET e Java, todas sobre o mesmo SQLite, JWT compartilhado, 53/53 no contrato e 21/21 no cross-stack. |
| 3 | `ciclo` | `ciclo-vida.gif` · `.mp4` | Máquina de estados + regras: criar (201) → editar status (200) → excluir com dependentes (409) → remover dependente (200) → soft delete (200) → restaurar (200), com efeitos no banco e triggers. |
| 4 | `er` | `modelo-er.gif` · `.mp4` | Modelo ER: 6 tabelas (PK/FK/UK/CHECK), relacionamentos 1:N acendendo (departamentos→cargos→funcionarios→dependentes), triggers → auditoria, usuários e views. |
| 5 | `dependentes` | `dependentes.gif` · `.mp4` | Relação 1:N na prática: funcionário 42 recebe 3 dependentes (validações), tentativa de exclusão bloqueada (409), edição de parentesco, remoção dos 3 e soft delete do funcionário. |
| 6 | `pipeline` | `pipeline-ci.gif` · `.mp4` | GitHub Actions (`.github/workflows/ci.yml`): push → checkout → setup dos 5 runtimes → deps → seed → build .NET → sobe as 5 stacks → `contract_test.py` ×5 (265 PASS) + lane da infra `docker-compose.yml` (MySQL, Postgres, Mongo, Redis, Oracle). |

## Como funciona

- `animacao.html` — cenas em HTML/CSS/SVG **determinísticas**: `window.setFrame(t)` desenha o instante `t` (sem `setTimeout`/CSS animation). Abra no navegador com `?scene=fluxo|stacks|ciclo|er|dependentes|pipeline` (e `?t=3.5` para um instante fixo).
- `capture.js` — Node 22+ (WebSocket nativo, sem dependências): abre Edge/Chrome headless via **DevTools Protocol**, chama `setFrame` quadro a quadro e salva PNGs em `%TEMP%`.
- `build_gifs.py` — Pillow: quantiza os quadros e monta o GIF (15 fps, loop infinito, ~2,4–3,3 MB cada).
- `build_mp4.py` — `imageio-ffmpeg` (traz ffmpeg estático): codifica os mesmos quadros em MP4 H.264 `yuv420p` + faststart (~0,2–0,8 MB cada).
- `build_all.ps1` — orquestra as 6 cenas (captura → GIF → MP4 → limpa quadros).

## Regerar

Requisitos: Node 22+, Python com Pillow e imageio-ffmpeg (`pip install pillow imageio-ffmpeg`), Microsoft Edge ou Google Chrome.

```powershell
powershell -ExecutionPolicy Bypass -File tools/animacao/build_all.ps1              # 6 cenas, 15 fps, GIF + MP4
powershell -ExecutionPolicy Bypass -File tools/animacao/build_all.ps1 -Fps 12 -Colors 160
powershell -ExecutionPolicy Bypass -File tools/animacao/build_all.ps1 -SkipMp4    # só GIFs
```

Pré-visualizar instantes sem gerar arquivos finais:

```powershell
node tools/animacao/capture.js er 12 "$env:TEMP\preview" --times=0.2,2.0,7.8
```

Navegador em caminho diferente: `node tools/animacao/capture.js ... --browser="C:\...\chrome.exe"`.
