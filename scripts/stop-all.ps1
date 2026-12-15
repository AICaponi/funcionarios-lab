# funcionarios-lab | encerra as stacks que estiverem ouvindo nas portas do laboratório
foreach ($port in 8080, 3001, 5000, 5080, 7070) {
    $conns = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
    if ($conns) {
        $conns | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object {
            try { Stop-Process -Id $_ -Force -ErrorAction Stop; Write-Host ">> parado PID $_ (porta $port)" -ForegroundColor Yellow } catch { }
        }
    }
}
