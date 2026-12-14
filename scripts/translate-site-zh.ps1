$ErrorActionPreference = 'Stop'
$chunks = [Console]::In.ReadToEnd() | ConvertFrom-Json
$page = Invoke-WebRequest -Uri 'https://www.bing.com/translator' -UseBasicParsing -SessionVariable translationSession
$ig = ([regex]::Match($page.Content, 'IG:"([^"]+)')).Groups[1].Value
$abuse = ([regex]::Match($page.Content, 'params_AbusePreventionHelper\s*=\s*\[([^\]]+)')).Groups[1].Value.Split(',')
if (-not $ig -or $abuse.Count -lt 2) { throw '无法读取翻译会话参数' }
$key = $abuse[0]
$token = $abuse[1].Trim('"')
$uri = "https://www.bing.com/ttranslatev3?isVertical=1&IG=$ig&IID=translator.5028.1"
$indexedChunks = for ($index = 0; $index -lt $chunks.Count; $index += 1) {
  [PSCustomObject]@{ Index = $index; Text = [string]$chunks[$index] }
}
$translated = $indexedChunks | ForEach-Object -Parallel {
  $body = @{ fromLang = 'en'; to = 'zh-Hans'; text = $_.Text; token = $using:token; key = $using:key }
  $response = Invoke-RestMethod -Method Post -Uri $using:uri -ContentType 'application/x-www-form-urlencoded' -Body $body -TimeoutSec 30
  [PSCustomObject]@{ Index = $_.Index; Text = [string]$response[0].translations[0].text }
} -ThrottleLimit 6
$results = $translated | Sort-Object Index | ForEach-Object Text
[Console]::Out.Write(($results | ConvertTo-Json -Compress))
