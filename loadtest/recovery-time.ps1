<#
  Self-healing test (DEV-14, NFR-AV-03: back to healthy within 30 s).
  Crashes the Node process inside a service with SIGKILL, the same way an
  out-of-memory kill ends it (exit code 137), and times how long Docker takes
  to restart the container and its health check to pass again.

    powershell -ExecutionPolicy Bypass -File loadtest\recovery-time.ps1 -Service event-1 -Runs 5

  Why not "docker kill"? Docker treats that as a manual stop, and the restart
  policy deliberately does not bring a manually stopped container back.
#>
param([string]$Service = 'event-1', [int]$Runs = 5)
$ErrorActionPreference = 'Stop'
$results = @()
for ($i = 1; $i -le $Runs; $i++) {
    $cid = (docker compose ps -q $Service).Trim()
    if (-not $cid) { throw "$Service is not running. Start it with: docker compose up -d" }
    $restarts = [int](docker inspect -f '{{.RestartCount}}' $cid)
    $watch = [System.Diagnostics.Stopwatch]::StartNew()
    docker exec $cid pkill -9 node | Out-Null
    # Wait until Docker has restarted it, then until the health check passes.
    while ([int](docker inspect -f '{{.RestartCount}}' $cid) -le $restarts) { Start-Sleep -Milliseconds 200 }
    while ((docker inspect -f '{{.State.Health.Status}}' $cid) -ne 'healthy') { Start-Sleep -Milliseconds 200 }
    $watch.Stop()
    $secs = [math]::Round($watch.Elapsed.TotalSeconds, 1)
    $results += [pscustomobject]@{ Run = $i; Service = $Service; RecoverySeconds = $secs }
    Write-Host "Run ${i}: $Service recovered in $secs s"
    Start-Sleep -Seconds 5
}
$avg = [math]::Round(($results | Measure-Object RecoverySeconds -Average).Average, 1)
$max = ($results | Measure-Object RecoverySeconds -Maximum).Maximum
Write-Host ""
Write-Host "Average: $avg s   Worst: $max s   (target: under 30 s)"
$out = Join-Path $PSScriptRoot "recovery-$Service-$(Get-Date -Format yyyyMMdd-HHmm).csv"
$results | Export-Csv -NoTypeInformation -Path $out
Write-Host "Saved to $out"
