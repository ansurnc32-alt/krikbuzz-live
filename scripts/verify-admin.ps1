param([string]$BaseUrl = '')
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$envPath = Join-Path $root '.env'
if (-not (Test-Path $envPath)) {
  Write-Output 'MongoDB Atlas connection: FAIL (.env not found)'
  exit 2
}

$envVars = @{}
foreach ($line in Get-Content -Path $envPath) {
  $trimmed = $line.Trim()
  if (-not $trimmed -or $trimmed.StartsWith('#')) { continue }
  $eq = $trimmed.IndexOf('=')
  if ($eq -lt 1) { continue }
  $k = $trimmed.Substring(0, $eq).Trim()
  $v = $trimmed.Substring($eq + 1).Trim()
  if (($v.StartsWith('"') -and $v.EndsWith('"')) -or ($v.StartsWith("'") -and $v.EndsWith("'"))) {
    $v = $v.Substring(1, $v.Length - 2)
  }
  $envVars[$k] = $v
}

$port = if ($envVars['PORT']) { $envVars['PORT'] } else { '3099' }
$base = if ($BaseUrl) { $BaseUrl.TrimEnd('/') } else { "http://localhost:$port" }

$mongoCheckScript = @'
import('./server/node_modules/mongoose/index.js').then(async ({ default: mongoose }) => {
  try {
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000, family: 4 });
    const count = await mongoose.connection.db.collection('users').countDocuments({ role: 'Admin' });
    console.log(JSON.stringify({ ok: mongoose.connection.readyState === 1, readyState: mongoose.connection.readyState, adminCount: count }));
    await mongoose.disconnect();
  } catch (err) {
    console.log(JSON.stringify({ ok: false, error: err?.name || 'ConnectionError' }));
    process.exitCode = 1;
  }
});
'@

$mongoResult = $null
Push-Location $root
try {
  $raw = node --env-file=.env --input-type=module -e $mongoCheckScript 2>$null
  if ($raw) { $mongoResult = $raw | ConvertFrom-Json }
} finally {
  Pop-Location
}

if (-not $mongoResult -or -not $mongoResult.ok) {
  $errName = if ($mongoResult -and $mongoResult.error) { $mongoResult.error } else { 'ConnectionError' }
  Write-Output "MongoDB Atlas connection: FAIL ($errName)"
  Write-Output 'Admin account exists: UNVERIFIED'
  Write-Output 'Admin login: UNVERIFIED'
  exit 3
}

Write-Output "MongoDB Atlas connection: PASS (readyState=$($mongoResult.readyState))"
$adminCount = [int]$mongoResult.adminCount
$adminExists = $adminCount -gt 0
Write-Output ("Admin account exists: " + $(if ($adminExists) { "PASS (count=$adminCount)" } else { 'FAIL (count=0)' }))

$email = $null
$password = $null
$secure = $null
try {
  $email = if ($env:ADMIN_EMAIL) { $env:ADMIN_EMAIL } elseif ($envVars['ADMIN_EMAIL']) { $envVars['ADMIN_EMAIL'] } else { Read-Host 'Admin email' }
  if ($env:ADMIN_PASSWORD) {
    $password = $env:ADMIN_PASSWORD
  } elseif ($envVars['ADMIN_PASSWORD']) {
    $password = $envVars['ADMIN_PASSWORD']
  } else {
    $secure = Read-Host 'Admin password (hidden)' -AsSecureString
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { $password = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
  }

  $loginStatus = 0
  $loginRole = ''
  try {
    $resp = Invoke-WebRequest -Uri "$base/api/auth/login" -Method POST -ContentType 'application/json' -Body (ConvertTo-Json -Compress @{ email = $email; password = $password }) -TimeoutSec 10 -UseBasicParsing
    $loginStatus = [int]$resp.StatusCode
    $parsed = $resp.Content | ConvertFrom-Json
    $loginRole = [string]$parsed.user.role
    $parsed = $null
  } catch {
    if ($_.Exception.Response) { $loginStatus = [int]$_.Exception.Response.StatusCode }
  }

  $loginOk = ($loginStatus -eq 200 -and $loginRole -eq 'Admin')
  Write-Output ("Admin login: " + $(if ($loginOk) { 'PASS' } else { "FAIL (HTTP $loginStatus)" }))
  if (-not $adminExists -or -not $loginOk) { exit 1 }
  exit 0
} finally {
  $password = $null
  $email = $null
  $secure = $null
  $envVars.Clear()
}
