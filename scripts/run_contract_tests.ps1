# funcionarios-lab | roda o MESMO teste de contrato em todas as stacks
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$stacks = @(
  @{ nome = 'php';    url = 'http://127.0.0.1:8080/api/v1' },
  @{ nome = 'node';   url = 'http://127.0.0.1:3001/api/v1' },
  @{ nome = 'flask';  url = 'http://127.0.0.1:5000/api/v1' },
  @{ nome = 'dotnet'; url = 'http://127.0.0.1:5080/api/v1' },
  @{ nome = 'java';   url = 'http://127.0.0.1:7070/api/v1' }
)
$falhas = 0
foreach ($s in $stacks) {
    Write-Host "`n################ $($s.nome) ################" -ForegroundColor Cyan
    python tests/contract_test.py $s.url
    if ($LASTEXITCODE -ne 0) { $falhas++ }
}
Write-Host "`n=== Stacks com falha: $falhas de $($stacks.Count) ===" -ForegroundColor $(if ($falhas) { 'Red' } else { 'Green' })
exit $falhas
