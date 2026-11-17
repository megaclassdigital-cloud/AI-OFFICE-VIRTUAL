# start-paperclip.ps1
# Menjalankan server Paperclip untuk AI Agent Office.
#
# Paperclip tidak mendukung Windows service (doctor: "Service management is not
# supported on win32"), jadi server harus dijalankan sebagai proses biasa.
# Script ini menjalankannya terlepas (detached) supaya tidak ikut mati ketika
# shell pemanggil ditutup.
#
# Pemakaian:
#   .\scripts\start-paperclip.ps1            # start detached, tulis log ke workspace\
#   .\scripts\start-paperclip.ps1 -Status    # cek apakah server hidup
#   .\scripts\start-paperclip.ps1 -Stop      # hentikan server
#   .\scripts\start-paperclip.ps1 -Foreground # jalankan di shell ini (Ctrl+C untuk stop)

[CmdletBinding()]
param(
    [switch]$Status,
    [switch]$Stop,
    [switch]$Foreground
)

$ErrorActionPreference = 'Stop'

# Versi dipin. Lihat docs/versions.md (aturan 9: upgrade = tugas terpisah).
$PaperclipVersion = '2026.1001.0'
$HealthUrl        = 'http://127.0.0.1:3177/api/health'
$RepoRoot         = Split-Path -Parent $PSScriptRoot
$LogDir           = Join-Path $RepoRoot 'workspace'
$OutLog           = Join-Path $LogDir 'paperclip-server.out.log'
$ErrLog           = Join-Path $LogDir 'paperclip-server.err.log'

function Get-NodePath {
    # PATH mesin/pengguna dimuat ulang supaya script tetap jalan di shell yang
    # dibuka sebelum Node dipasang.
    $machine = [System.Environment]::GetEnvironmentVariable('Path', 'Machine')
    $user    = [System.Environment]::GetEnvironmentVariable('Path', 'User')
    return "$machine;$user"
}

function Get-PaperclipEntry {
    # Entry point paket paperclipai yang sudah ada di cache npx. Memanggil `node <entry> run` langsung menghemat ~45 detik per boot
    # (terukur 24 Okt 2026: `npx --yes paperclipai@ver --version` 56 dtk vs node langsung 12 dtk) dan tidak bergantung pada jaringan.
    # Hanya versi yang cocok dengan pin yang dipakai; bila tidak ada, kembali ke npx (yang mengunduh).
    # Cache npm dipindah ke D: (12 Nov 2026) agar C: tidak penuh; C: tetap dicek sebagai cadangan.
    $roots = @('D:\npm-cache\_npx', (Join-Path $env:LOCALAPPDATA 'npm-cache\_npx')) | Where-Object { Test-Path $_ }
    if (-not $roots) { return $null }
    foreach ($d in ($roots | ForEach-Object { Get-ChildItem -LiteralPath $_ -Directory -ErrorAction SilentlyContinue })) {
        $pkg = Join-Path $d.FullName 'node_modules\paperclipai\package.json'
        $entry = Join-Path $d.FullName 'node_modules\paperclipai\dist\index.js'
        if ((Test-Path $pkg) -and (Test-Path $entry)) {
            try { if ((Get-Content -LiteralPath $pkg -Raw | ConvertFrom-Json).version -eq $PaperclipVersion) { return $entry } } catch { }
        }
    }
    return $null
}

function Get-RunCommand {
    $entry = Get-PaperclipEntry
    if ($entry) {
        $node = (Get-Command node -ErrorAction SilentlyContinue).Source
        # Batas heap HANYA untuk server Paperclip (flag node, tidak diwarisi agen). Tanpa batas, V8 membiarkan heap membengkak ke ±2 GB di mesin 8 GB dan memicu peringatan RAM.
        if ($node) { return "& '$($node -replace "'","''")' --max-old-space-size=1536 '$($entry -replace "'","''")' run" }
    }
    return "npx --yes paperclipai@$PaperclipVersion run"
}

function Test-PaperclipHealth {
    try {
        $h = Invoke-RestMethod -Uri $HealthUrl -TimeoutSec 5
        return $h
    } catch {
        return $null
    }
}

function Get-PaperclipProcess {
    # Proses node yang menjalankan paperclipai, bukan aplikasi Node lain milik owner
    # (ERP-KIOS, JARVIS). Dicocokkan dari command line.
    Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -and $_.CommandLine -match 'paperclipai' }
}

function Repair-Plugins {
    # Saat boot, worker plugin dimuat bersamaan dengan Postgres. Impor dingin SDK memakan
    # ~8 detik di mesin ini, sedangkan Paperclip membatasi RPC "initialize" 15 detik, jadi
    # plugin sering berstatus `error` setelah restart padahal tidak ada yang rusak
    # (terbukti di L0.4/G0: `plugin enable` saat mesin tenang langsung `ready`).
    # Perbaikan memakai CLI resmi, bukan mengubah core.
    try {
        $plugins = Invoke-RestMethod -Uri 'http://127.0.0.1:3177/api/plugins' -TimeoutSec 20
    } catch {
        Write-Warning "Tidak bisa membaca daftar plugin: $($_.Exception.Message)"
        return
    }
    if ($plugins -isnot [System.Array] -and $plugins.PSObject.Properties.Name -contains 'plugins') { $plugins = $plugins.plugins }
    $repairLog = Join-Path $LogDir 'plugin-repair.log'
    foreach ($pl in $plugins) {
        $key = if ($pl.key) { $pl.key } else { $pl.pluginKey }
        # error / disabled / upgrade_pending semuanya dapat dipulihkan lewat `plugin enable`; sampai 3 percobaan (impor dingin SDK bisa melewati batas 15 dtk saat mesin sibuk).
        if ($pl.status -in @('error', 'disabled', 'upgrade_pending')) {
            for ($try = 1; $try -le 3; $try++) {
                Write-Host "Plugin '$key' berstatus $($pl.status). Mengaktifkan ulang (percobaan $try)..."
                Push-Location $env:TEMP
                $ent = Get-PaperclipEntry
                if ($ent) { $exe = 'node'; $cliArgs = @($ent, 'plugin', 'enable', $key) } else { $exe = 'npx'; $cliArgs = @('--yes', "paperclipai@$PaperclipVersion", 'plugin', 'enable', $key) }
                $out = (& $exe $cliArgs 2>&1 | ForEach-Object { "$_" }) -join ' '
                Pop-Location
                Start-Sleep -Seconds 12
                $now = $null
                try { $all = Invoke-RestMethod -Uri 'http://127.0.0.1:3177/api/plugins' -TimeoutSec 20; if ($all -isnot [System.Array] -and $all.PSObject.Properties.Name -contains 'plugins') { $all = $all.plugins }; $now = ($all | Where-Object { ($_.key -eq $key) -or ($_.pluginKey -eq $key) } | Select-Object -First 1) } catch { }
                $line = "$(Get-Date -Format o) $key percobaan ${try}: status sebelum=$($pl.status) sesudah=$($now.status) :: $($out.Substring(0, [Math]::Min(160, $out.Length)))"
                Write-Host "  $line"; try { Add-Content -LiteralPath $repairLog -Value $line } catch { }
                if ($now.status -eq 'ready') { break }
                if ($now -and $now.status -notin @('error', 'disabled', 'upgrade_pending')) { break }
                $pl = $now
            }
        }
    }
}

# Backend pilihan: berkas workspace\BACKEND berisi "hub" = AAO Hub (scripts\hub\server.mjs, SQLite, ~75 MB) menggantikan Paperclip di port 3177.
# Hapus berkas itu (atau isi "paperclip") untuk kembali ke Paperclip. Pemanggil lama (launcher, skrip) tidak berubah.
$BackendFile = Join-Path $LogDir 'BACKEND'
$UseHub = (Test-Path -LiteralPath $BackendFile) -and ((Get-Content -LiteralPath $BackendFile -Raw).Trim() -eq 'hub')
if ($UseHub) {
    $hubProcs = { @(Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -match 'hub[\\/]+server\.mjs' -and $_.CommandLine -notmatch '--port 3178' }) }
    if ($Status) {
        $h = Test-PaperclipHealth
        if ($h) { Write-Host "AAO Hub HIDUP  status=$($h.status) version=$($h.version)"; exit 0 }
        Write-Host 'AAO Hub MATI'; exit 1
    }
    if ($Stop) {
        foreach ($p in (& $hubProcs)) { Write-Host "Menghentikan Hub PID $($p.ProcessId)"; Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
        exit 0
    }
    if (Test-PaperclipHealth) { Write-Host 'AAO Hub sudah berjalan.'; exit 0 }
    if ((& $hubProcs).Count -gt 0) { Write-Host 'Proses Hub ada tetapi belum menjawab: tidak menyalakan duplikat.'; exit 0 }
    $env:Path = Get-NodePath
    $toolsBin = Join-Path $RepoRoot 'tools\npm-global'
    if (Test-Path $toolsBin) { $env:Path = "$toolsBin;$($env:Path)" }
    if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Path $LogDir -Force | Out-Null }
    $hubScript = Join-Path $RepoRoot 'scripts\hub\server.mjs'
    $hubOut = Join-Path $LogDir 'hub-server.out.log'; $hubErr = Join-Path $LogDir 'hub-server.err.log'
    $node = (Get-Command node -ErrorAction SilentlyContinue).Source
    $inner = "`$env:Path = '$($env:Path -replace "'","''")'; & '$($node -replace "'","''")' --max-old-space-size=256 '$($hubScript -replace "'","''")' --port 3177"
    Start-Process -FilePath 'powershell.exe' -ArgumentList '-NoProfile', '-NonInteractive', '-Command', $inner -WindowStyle Hidden -RedirectStandardOutput $hubOut -RedirectStandardError $hubErr | Out-Null
    $deadline = (Get-Date).AddSeconds(90)
    while ((Get-Date) -lt $deadline) { Start-Sleep -Seconds 2; if (Test-PaperclipHealth) { Write-Host 'SIAP. AAO Hub di http://127.0.0.1:3177'; exit 0 } }
    Write-Warning "Hub belum menjawab dalam 90 detik. Periksa $hubOut dan $hubErr."; exit 1
}

if ($Status) {
    $h = Test-PaperclipHealth
    if ($h) {
        Write-Host "Paperclip HIDUP  status=$($h.status) version=$($h.version) bootstrap=$($h.bootstrapStatus)"
        Write-Host "URL: http://127.0.0.1:3177"
        exit 0
    }
    Write-Host 'Paperclip MATI (tidak ada respons di http://127.0.0.1:3177)'
    exit 1
}

if ($Stop) {
    $procs = Get-PaperclipProcess
    if (-not $procs) {
        Write-Host 'Tidak ada proses Paperclip yang berjalan.'
        exit 0
    }
    foreach ($p in $procs) {
        Write-Host "Menghentikan PID $($p.ProcessId)"
        Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
    }
    Write-Host 'Paperclip dihentikan. Proses postgres ikut berhenti beberapa detik kemudian.'
    exit 0
}

# Sudah hidup? Jangan start dua kali.
$existing = Test-PaperclipHealth
if ($existing) {
    Write-Host "Paperclip sudah berjalan (status=$($existing.status)). Server tidak dinyalakan ulang."
    Repair-Plugins   # menyembuhkan plugin `error` tanpa restart server
    Write-Host 'URL: http://127.0.0.1:3177'
    exit 0
}

# Proses Paperclip sudah ada tetapi belum sehat (masih booting / memulihkan database setelah mati listrik atau tidur): JANGAN menyalakan yang kedua.
# Dua server berebut satu database tertanam, keduanya tidak pernah membuka port, dan RAM habis (terbukti 16 Okt 2026). Yang macet dihentikan lewat -Stop.
$already = @(Get-PaperclipProcess | Where-Object { $_.CommandLine -match 'paperclipai[\\/]+dist' })
if ($already.Count -gt 0) {
    Write-Host "Proses server Paperclip sudah ada (PID $($already.ProcessId -join ', ')) tetapi belum sehat: tidak menyalakan duplikat. Pakai -Stop bila macet."
    exit 0
}

if (-not (Test-Path $LogDir)) {
    New-Item -ItemType Directory -Path $LogDir -Force | Out-Null
}

# Postgres tertanam menulis db\postmaster.pid berisi PID-nya. Bila Paperclip dimatikan paksa, berkas itu tertinggal; lalu PID-nya dipakai ulang oleh
# proses LAIN (mis. gk.exe, chrome) dan Paperclip menolak start: "Refusing to reuse PostgreSQL: its data directory belongs to another instance".
# Hapus berkas itu HANYA bila PID di dalamnya bukan proses postgres yang hidup (Postgres sendiri melakukan pemulihan WAL saat start; data aman).
function Clear-StalePostmasterPid {
    $pidFile = Join-Path $env:USERPROFILE '.paperclip\instances\default\db\postmaster.pid'
    if (-not (Test-Path $pidFile)) { return }
    $first = (Get-Content -LiteralPath $pidFile -TotalCount 1 -ErrorAction SilentlyContinue)
    $owner = $null
    if ($first -match '^[0-9]+$') { $owner = Get-Process -Id ([int]$first) -ErrorAction SilentlyContinue }
    if ($owner -and $owner.ProcessName -match '^postgres') { return }   # Postgres sungguhan masih hidup: jangan disentuh
    Write-Host "postmaster.pid basi (PID $first bukan postgres: $(if ($owner) { $owner.ProcessName } else { 'tidak ada proses' })). Dihapus agar Paperclip bisa start."
    Remove-Item -LiteralPath $pidFile -Force -ErrorAction SilentlyContinue
}
if (-not $Foreground) { Clear-StalePostmasterPid }

$env:Path = Get-NodePath
# CLI global (claude, gemini, opencode) disalin ke tools\npm-global karena aplikasi Claude (paket MSIX) menyimpan instalasi npm global buatannya di penyimpanan
# virtual yang TIDAK terlihat oleh proses yang menyala dari login Windows (terbukti 16 Okt 2026: "Command not found in PATH"). Salinan di repo (D:) terlihat semua proses.
$toolsBin = Join-Path $RepoRoot 'tools\npm-global'
if (Test-Path $toolsBin) { $env:Path = "$toolsBin;$($env:Path)" }
# Gemini CLI ACP cold start can exceed Paperclip default of 15s on this machine.
$env:ACPX_GEMINI_ACP_STARTUP_TIMEOUT_MS = '120000'
# Boot cepat tanpa jaringan: cek pembaruan Paperclip (fetch registry, lambat/menggantung saat jaringan belum siap) dan notifier npm dimatikan.
$env:PAPERCLIP_UPDATE_CHECK = '0'
$env:NO_UPDATE_NOTIFIER = '1'
$env:npm_config_update_notifier = 'false'

if ($Foreground) {
    Write-Host "Menjalankan Paperclip $PaperclipVersion di shell ini. Ctrl+C untuk berhenti."
    Invoke-Expression (Get-RunCommand)
    exit $LASTEXITCODE
}

Write-Host "Menjalankan Paperclip $PaperclipVersion secara detached..."
$inner = "`$env:Path = '$($env:Path -replace "'","''")'; $(Get-RunCommand)"

Start-Process -FilePath 'powershell.exe' `
    -ArgumentList '-NoProfile', '-NonInteractive', '-Command', $inner `
    -WindowStyle Hidden `
    -RedirectStandardOutput $OutLog `
    -RedirectStandardError $ErrLog | Out-Null

Write-Host "Log: $OutLog"
Write-Host 'Menunggu server siap (embedded Postgres butuh waktu di mesin ini)...'

# Boot dingin di mesin ini (2 core) terukur 6-8 menit; 5 menit terbukti kurang (L0.4).
$deadline = (Get-Date).AddMinutes(12)
while ((Get-Date) -lt $deadline) {
    Start-Sleep -Seconds 5
    $h = Test-PaperclipHealth
    if ($h -and $h.status -eq 'ok') {
        Write-Host "SIAP. status=$($h.status) version=$($h.version)"
        Repair-Plugins
        Write-Host 'URL: http://127.0.0.1:3177'
        exit 0
    }
}

Write-Warning "Server belum menjawab 'ok' dalam 12 menit. Periksa $OutLog dan $ErrLog."
exit 1
