# start-paperclip.ps1  (nama dipertahankan agar launcher, skrip, dan dokumen lama tetap bekerja)
# Menjalankan AAO Hub, server milik repo ini (scripts\hub\server.mjs, SQLite), di http://127.0.0.1:3177.
# Sejak 17 Nov 2026 Paperclip tidak dipakai lagi; kodenya dihapus dari skrip ini. Cadangan Paperclip: D:\Backups\paperclip-2026-11-17
# (rollback = checkout commit sebelum ddbbd44 + pasang ulang dari cadangan; lihat docs/migration/HUB-PLAN.md).
#
# Pemakaian:
#   .\scripts\start-paperclip.ps1            # nyalakan detached (log ke workspace\hub-server.*.log)
#   .\scripts\start-paperclip.ps1 -Status    # cek hidup
#   .\scripts\start-paperclip.ps1 -Stop      # hentikan
#   .\scripts\start-paperclip.ps1 -Foreground

[CmdletBinding()]
param(
    [switch]$Status,
    [switch]$Stop,
    [switch]$Foreground
)

$ErrorActionPreference = 'Stop'
$HealthUrl = 'http://127.0.0.1:3177/api/health'
$RepoRoot  = Split-Path -Parent $PSScriptRoot
$LogDir    = Join-Path $RepoRoot 'workspace'
$HubScript = Join-Path $RepoRoot 'scripts\hub\server.mjs'
$OutLog    = Join-Path $LogDir 'hub-server.out.log'
$ErrLog    = Join-Path $LogDir 'hub-server.err.log'

function Get-NodePath {
    $machine = [System.Environment]::GetEnvironmentVariable('Path', 'Machine')
    $user    = [System.Environment]::GetEnvironmentVariable('Path', 'User')
    return "$machine;$user"
}

function Test-Health {
    try { return Invoke-RestMethod -Uri $HealthUrl -TimeoutSec 5 } catch { return $null }
}

function Get-HubProcess {
    # Hanya proses node milik Hub (dikenali dari command line), bukan Node lain milik owner (ERP-KIOS, JARVIS). Port 3178 = uji coba.
    @(Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -match 'hub[\\/]+server\.mjs' -and $_.CommandLine -notmatch '--port 3178' })
}

if ($Status) {
    $h = Test-Health
    if ($h) { Write-Host "AAO Hub HIDUP  status=$($h.status) version=$($h.version) rssMB=$($h.rssMB)"; exit 0 }
    Write-Host 'AAO Hub MATI (tidak ada respons di http://127.0.0.1:3177)'
    exit 1
}

if ($Stop) {
    $procs = Get-HubProcess
    if ($procs.Count -eq 0) { Write-Host 'Tidak ada proses Hub yang berjalan.'; exit 0 }
    foreach ($p in $procs) { Write-Host "Menghentikan Hub PID $($p.ProcessId)"; Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
    exit 0
}

if (Test-Health) { Write-Host 'AAO Hub sudah berjalan.'; exit 0 }
if ((Get-HubProcess).Count -gt 0) { Write-Host 'Proses Hub ada tetapi belum menjawab: tidak menyalakan duplikat. Pakai -Stop bila macet.'; exit 0 }

if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Path $LogDir -Force | Out-Null }
$env:Path = Get-NodePath
# CLI agen (claude, opencode, gemini) disalin ke tools\npm-global: instalasi npm global buatan aplikasi Claude (MSIX) tidak terlihat oleh proses yang menyala dari login Windows.
$toolsBin = Join-Path $RepoRoot 'tools\npm-global'
if (Test-Path $toolsBin) { $env:Path = "$toolsBin;$($env:Path)" }
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { Write-Error 'node tidak ditemukan di PATH'; exit 1 }

if ($Foreground) {
    & $node --max-old-space-size=256 $HubScript --port 3177
    exit $LASTEXITCODE
}

$inner = "`$env:Path = '$($env:Path -replace "'","''")'; & '$($node -replace "'","''")' --max-old-space-size=256 '$($HubScript -replace "'","''")' --port 3177"
Start-Process -FilePath 'powershell.exe' -ArgumentList '-NoProfile', '-NonInteractive', '-Command', $inner -WindowStyle Hidden -RedirectStandardOutput $OutLog -RedirectStandardError $ErrLog | Out-Null

$deadline = (Get-Date).AddSeconds(90)
while ((Get-Date) -lt $deadline) {
    Start-Sleep -Seconds 2
    if (Test-Health) { Write-Host 'SIAP. AAO Hub di http://127.0.0.1:3177'; exit 0 }
}
Write-Warning "Hub belum menjawab dalam 90 detik. Periksa $OutLog dan $ErrLog."
exit 1
