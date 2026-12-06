# E2-06 端到端：『保存为图片并插入』后，图片显示宽度应与屏显公式一致（防止 3x 图显示成 3 倍大）。
# 依赖 siyuan-nav-eval.ps1（新标签 + Page.navigate + 调试参数走文件）与页面里的调试入口。
param(
  [Parameter(Mandatory=$true)][string]$DocId,
  [Parameter(Mandatory=$true)][string]$BlockId,
  [string]$WorkRoot = "D:\projects\github\siyuan-typst-plugin\tmp\siyuan-host-20261124",
  [double]$RatioMin = 0.85,
  [double]$RatioMax = 1.25,
  [int]$Port = 6810,
  [string]$OutFile = ""
)
$ErrorActionPreference = "Stop"
trap { Write-Error $_; exit 1 }
$repo = "D:\projects\github\siyuan-typst-plugin"
$url = "http://127.0.0.1:$Port/?id=$DocId&typst-debug=1"
$urlFile = Join-Path $WorkRoot "url-width.txt"
[System.IO.File]::WriteAllText($urlFile, $url, (New-Object System.Text.UTF8Encoding $false))
$probe = Join-Path $WorkRoot "probe-insert-width.js"
$resultFile = Join-Path $WorkRoot "insert-width.json"
$navScript = Join-Path $repo "scripts\test\host\siyuan-nav-eval.ps1"
$output = & cmd.exe /c "powershell -NoProfile -ExecutionPolicy Bypass -File `"$navScript`" -UrlFile `"$urlFile`" -ExprFile `"$probe`" -OutFile `"$resultFile`" -Port $Port" 2>&1
if ($LASTEXITCODE -ne 0) { Write-Output ($output | Out-String); throw "探针执行失败（exit $LASTEXITCODE）" }

$raw = [System.IO.File]::ReadAllText($resultFile, [System.Text.Encoding]::UTF8)
$data = $raw | ConvertFrom-Json
$failures = @()
if ($data.ok -ne $true) { $failures += "探针失败：$($data.reason)" }
else {
  if ($null -eq $data.imgWidth) { $failures += "没有检测到新插入的图片（before=$($data.beforeCount), after=$($data.afterCount)）" }
  elseif ($null -eq $data.ratio) { $failures += "无法计算宽度比（svgWidth=$($data.svgWidth)）" }
  elseif ($data.ratio -lt $RatioMin -or $data.ratio -gt $RatioMax) {
    $failures += "图片宽度与公式不一致：img=$($data.imgWidth)px svg=$($data.svgWidth)px ratio=$($data.ratio)（期望 $RatioMin~$RatioMax）"
  }
}
$report = [ordered]@{ docId = $DocId; blockId = $BlockId; probe = $data; assertionFailures = $failures }
$json = $report | ConvertTo-Json -Depth 10
if ($OutFile -ne "") { [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false)) }
if ($failures.Count -gt 0) {
  foreach ($failure in $failures) { Write-Output "export-width: FAILED - $failure" }
  exit 1
}
Write-Output ("export-width: OK (img=$($data.imgWidth)px svg=$($data.svgWidth)px ratio=$($data.ratio))")
exit 0
