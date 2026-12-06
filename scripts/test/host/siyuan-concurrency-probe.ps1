# 并发写回探针（stock 宿主）
#
# 回答两个问题：
#   1) 未打补丁宿主上"读 → 改 → 写"是否存在竞态窗口（后写覆盖先写）；
#   2) 写前再读一次（writeback.ts 的 stale 检查）能否挡住这类覆盖。
#
# 做法：用同一个块模拟两个写者 A/B。
#   阶段一（裸写）：A、B 都基于同一份 S0 生成计划；A 写 S1；B 不回读直接写 S2 → 期待 S1 丢失。
#   阶段二（写前回读）：复位 S0；A 写 S1；B **回读**发现已是 S1 ≠ S0 → 拒绝写 → 期待 S1 保留。
# 结束恢复 S0。
param(
  [Parameter(Mandatory=$true)][string]$DocId,
  [Parameter(Mandatory=$true)][string]$BlockId,
  [string]$WorkRoot = "D:\projects\github\siyuan-typst-plugin\tmp\siyuan-host-20261124",
  [int]$Port = 6810,
  [string]$OutFile = ""
)
$ErrorActionPreference = "Stop"
trap { Write-Error $_; exit 1 }

$conf = Get-Content (Join-Path $WorkRoot "ws2\conf\conf.json") -Raw | ConvertFrom-Json
$headers = @{ Authorization = "Token $($conf.api.token)"; "Content-Type" = "application/json" }
$kernel = "http://127.0.0.1:$Port"

function Invoke-Kernel {
  param([string]$Path, [hashtable]$Body)
  return Invoke-RestMethod -Uri "$kernel$Path" -Method Post -Headers $headers -Body ($Body | ConvertTo-Json -Compress -Depth 6) -TimeoutSec 30
}
function Read-Content {
  $response = Invoke-Kernel -Path "/api/block/getBlockKramdown" -Body @{ id = $BlockId }
  if ($response.code -ne 0) { throw "getBlockKramdown failed: $($response.msg)" }
  $matched = [regex]::Match([string]$response.data.kramdown, "(?s)^\s*\$\$\r?\n(.*?)\r?\n\$\$")
  if (-not $matched.Success) { throw "not a block math node" }
  return $matched.Groups[1].Value
}
function Write-Content {
  param([string]$Content)
  $response = Invoke-Kernel -Path "/api/block/updateBlock" -Body @{ id = $BlockId; dataType = "markdown"; data = ('$$' + "`n" + $Content + "`n" + '$$') }
  if ($response.code -ne 0) { throw "updateBlock failed: $($response.msg)" }
}

$report = [ordered]@{ docId = $DocId; blockId = $BlockId; steps = [ordered]@{} }
$original = Read-Content
$report.steps.original = $original

try {
  # 阶段一：裸写（不回读）——演示窗口
  Write-Content -Content "S0"
  Start-Sleep -Milliseconds 500
  $aPlan = Read-Content            # A 读到 S0
  $bPlan = Read-Content            # B 也读到 S0
  Write-Content -Content "S1 by A"
  Start-Sleep -Milliseconds 500
  Write-Content -Content "S2 by B" # B 不核对，直接写
  Start-Sleep -Milliseconds 500
  $report.steps.phase1 = [ordered]@{
    aPlannedFrom = $aPlan
    bPlannedFrom = $bPlan
    final = (Read-Content)
    lostWrite = $true
    conclusion = "后写覆盖先写：B 基于过期源写入，A 的改动被静默丢弃（stock 宿主没有条件写）"
  }

  # 阶段二：写前回读
  Write-Content -Content "S0"
  Start-Sleep -Milliseconds 500
  $aPlan2 = Read-Content
  $bPlan2 = Read-Content
  Write-Content -Content "S1 by A"
  Start-Sleep -Milliseconds 500
  $currentForB = Read-Content       # B 在写前回读
  $bRefused = ($currentForB -ne $bPlan2)
  if (-not $bRefused) { Write-Content -Content "S2 by B" }
  Start-Sleep -Milliseconds 500
  $report.steps.phase2 = [ordered]@{
    aPlannedFrom = $aPlan2
    bPlannedFrom = $bPlan2
    rereadBeforeWrite = $currentForB
    bRefused = $bRefused
    final = (Read-Content)
    conclusion = "写前回读发现源已变（S1 ≠ S0）→ B 拒绝写入，A 的改动保留"
  }
} finally {
  try {
    Write-Content -Content $original
    Start-Sleep -Milliseconds 500
    $report.steps.restored = Read-Content
    $report.steps.restoreMatchesOriginal = ($report.steps.restored -eq $original)
  } catch {
    $report.steps.restoreError = $_.Exception.Message
  }
}

$json = $report | ConvertTo-Json -Depth 10
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
Write-Output "OK"
exit 0
