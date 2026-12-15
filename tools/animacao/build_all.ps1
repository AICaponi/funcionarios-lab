# funcionarios-lab | gera os 3 GIFs animados dos diagramas (docs/diagramas/*.gif)
# Requisitos: Node 22+ (WebSocket nativo), Pillow, Edge ou Chrome instalado.
# Uso: powershell -ExecutionPolicy Bypass -File tools/animacao/build_all.ps1 [-Fps 12] [-Colors 128]
param([int]$Fps = 12, [int]$Colors = 128)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location $root
$outDir = Join-Path $root 'docs\diagramas'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$base = Join-Path $env:TEMP 'funcionarios-lab-anim'
$map = @(
  @{ scene = 'fluxo';  gif = 'fluxo-requisicao.gif' },
  @{ scene = 'stacks'; gif = 'multi-stack.gif' },
  @{ scene = 'ciclo';  gif = 'ciclo-vida.gif' }
)
foreach ($m in $map) {
    $frames = Join-Path $base $m.scene
    if (Test-Path $frames) { Remove-Item $frames -Recurse -Force }
    node tools/animacao/capture.js $m.scene $Fps $frames
    if ($LASTEXITCODE -ne 0) { throw "Falha ao capturar $($m.scene)" }
    python tools/animacao/build_gifs.py $frames (Join-Path $outDir $m.gif) --fps $Fps --colors $Colors
    if ($LASTEXITCODE -ne 0) { throw "Falha ao montar $($m.gif)" }
    Remove-Item $frames -Recurse -Force
}
Get-ChildItem $outDir | Select-Object Name, @{n = 'MB'; e = { [math]::Round($_.Length / 1MB, 2) } }
