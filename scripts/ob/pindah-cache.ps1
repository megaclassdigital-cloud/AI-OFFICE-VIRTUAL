param([string]$Src,[string]$Dst)
if (-not (Test-Path $Src)) { "SKIP $Src tidak ada"; exit }
$it = Get-Item $Src -Force
if ($it.Attributes -band [IO.FileAttributes]::ReparsePoint) { "SKIP $Src sudah junction"; exit }
New-Item -ItemType Directory -Force $Dst | Out-Null
robocopy $Src $Dst /E /MOVE /R:1 /W:1 /NFL /NDL /NJH /NP /NS /NC | Select-Object -Last 6
if ((Get-ChildItem $Src -Force -Recurse -EA SilentlyContinue | Measure-Object).Count -eq 0) {
  Remove-Item $Src -Force -Recurse -EA SilentlyContinue
  New-Item -ItemType Junction -Path $Src -Target $Dst | Out-Null
  "OK junction $Src -> $Dst"
} else { "SISA terkunci di $Src (tanpa junction; data sudah di $Dst sebagian)" }
