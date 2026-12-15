# Diagramas animados (GIFs)

Geram os 3 GIFs de `docs/diagramas/`:

| GIF | Cena (`?scene=`) | O que mostra |
|---|---|---|
| `fluxo-requisicao.gif` | `fluxo` | Fluxo técnico completo de `POST /api/v1/funcionarios`: SPA → HTTP/JWT → front controller → auth/RBAC → validação → PDO/SQLite → trigger de auditoria → resposta/UI. 8 etapas com trechos de código, SQL e status HTTP. |
| `multi-stack.gif` | `stacks` | A mesma SPA alternando entre PHP, Node, Flask, .NET e Java, todas sobre o mesmo SQLite, com JWT compartilhado e 53/53 no contrato. |
| `ciclo-vida.gif` | `ciclo` | Máquina de estados + regras: criar (201) → editar status (200) → excluir com dependentes (409) → remover dependente (200) → soft delete (200) → restaurar (200), com efeitos no banco e triggers. |

## Como funciona

- `animacao.html` — cena em HTML/CSS/SVG **determinística**: `window.setFrame(t)` desenha o instante `t` (sem `setTimeout`/CSS animation). Abra no navegador com `?scene=fluxo|stacks|ciclo` (e `?t=3.5` para um instante fixo).
- `capture.js` — Node 22+ (WebSocket nativo, sem dependências): abre Edge/Chrome headless via **DevTools Protocol**, chama `setFrame` quadro a quadro e salva PNGs em `%TEMP%`.
- `build_gifs.py` — Pillow: quantiza os quadros e monta o GIF (12 fps, loop infinito, ~2–2,4 MB cada).
- `build_all.ps1` — orquestra os três.

## Regerar

Requisitos: Node 22+, Python com Pillow (`pip install pillow`), Microsoft Edge ou Google Chrome.

```powershell
powershell -ExecutionPolicy Bypass -File tools/animacao/build_all.ps1            # 12 fps, 128 cores
powershell -ExecutionPolicy Bypass -File tools/animacao/build_all.ps1 -Fps 15 -Colors 160
```

Pré-visualizar um instante sem gerar GIF:

```powershell
node tools/animacao/capture.js fluxo 12 "$env:TEMP\preview" --times=0.2,4.8,9.6
```

Navegador em caminho diferente: `node tools/animacao/capture.js ... --browser="C:\...\chrome.exe"`.
