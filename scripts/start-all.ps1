# funcionarios-lab | sobe as 5 stacks locais (SQLite compartilhado em data/empresa.sqlite)
# Uso:  powershell -ExecutionPolicy Bypass -File scripts/start-all.ps1 [-Seed]
param([switch]$Seed)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$logs = Join-Path $root 'logs'
New-Item -ItemType Directory -Force -Path $logs | Out-Null

if ($Seed -or -not (Test-Path (Join-Path $root 'data\empresa.sqlite'))) {
    Write-Host '>> Gerando banco (seed)...' -ForegroundColor Cyan
    python scripts/seed.py
}

function Start-Stack($nome, $file, $argsList, $workdir, $port) {
    $busy = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
    if ($busy) { Write-Host ">> $nome já está rodando na porta $port" -ForegroundColor DarkGray; return }
    Start-Process -FilePath $file -ArgumentList $argsList -WorkingDirectory $workdir -WindowStyle Hidden `
        -RedirectStandardOutput (Join-Path $logs "$nome.out.log") -RedirectStandardError (Join-Path $logs "$nome.err.log") | Out-Null
    Start-Sleep -Milliseconds 700
    Write-Host ">> $nome iniciado em http://127.0.0.1:$port" -ForegroundColor Green
}

# 1) PHP 8.4 (stack de referência + SPA + Swagger UI) -> http://127.0.0.1:8080
Start-Stack 'php' 'php' @('-S', '127.0.0.1:8080', '-t', 'apis/php/public', 'apis/php/public/index.php') $root 8080
# 2) Node.js Express -> http://127.0.0.1:3001/api/v1
if (-not (Test-Path (Join-Path $root 'apis\node\node_modules'))) { Push-Location apis\node; npm install --no-audit --no-fund | Out-Null; Pop-Location }
Start-Stack 'node' 'node' @('server.js') (Join-Path $root 'apis\node') 3001
# 3) Python Flask -> http://127.0.0.1:5000/api/v1
Start-Stack 'flask' 'python' @('apis/python-flask/app.py') $root 5000
# 4) C# ASP.NET Core 8 -> http://127.0.0.1:5080/api/v1
$exe = Join-Path $root 'apis\dotnet\bin\Release\net8.0\FuncionariosLab.exe'
if (-not (Test-Path $exe)) { Push-Location apis\dotnet; dotnet build -c Release -v q --nologo | Out-Null; Pop-Location }
Start-Stack 'dotnet' $exe @() $root 5080
# 5) Java 21 -> http://127.0.0.1:7070/api/v1
Start-Stack 'java' 'java' @('-cp', 'apis/java/lib/*;apis/java/out', 'Api') $root 7070

Start-Sleep -Seconds 2
Write-Host ''
Write-Host 'Pronto! Abra a SPA: ' -NoNewline; Write-Host 'http://127.0.0.1:8080' -ForegroundColor Yellow
Write-Host 'Login: admin@empresa.local / Admin@123  (ou RH / LEITOR na tela de login)'
Write-Host 'Na sidebar, troque o "Backend (mesmo contrato)" entre PHP, Node, Flask, .NET e Java.'
Write-Host 'API Docs (Swagger): http://127.0.0.1:8080/docs'
