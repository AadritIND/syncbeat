# Run from the linked project with an authenticated Vercel CLI. Never print a key.
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path "$PSScriptRoot/../..").Path
$source = Get-ChildItem -LiteralPath $root -File | Where-Object { $_.Name -in 'apikeys.txt','apikey.txt' } | Select-Object -First 1
if (!$source) { throw 'Put the provider keys in the ignored apikeys.txt file at the project root.' }
$key = [regex]::Match([IO.File]::ReadAllText($source.FullName),'gsk_[A-Za-z0-9_-]{20,}').Value
if (!$key) { throw 'No Groq credential found.' }
Push-Location "$root/website"
try {
  if ((Get-Content .vercel/project.json -Raw | ConvertFrom-Json).projectName -ne 'syncbeatt') { throw 'Expected the linked syncbeatt project.' }
  $names = vercel.cmd env ls production --json --non-interactive | Out-String
  if ($LASTEXITCODE) { throw 'Unable to list production variable names. Check Vercel CLI access and your connection.' }
  if ($names -notmatch '\bGROQ_API_KEY\b') {
    $key | vercel.cmd env add GROQ_API_KEY production --sensitive --yes --non-interactive
    if ($LASTEXITCODE) { throw 'Failed to add the production variable.' }
  } else {
    Write-Output 'Keeping the existing production key.'
  }
  $key = $null
  vercel.cmd redeploy https://syncbeatt.vercel.app --target production --non-interactive
  if ($LASTEXITCODE) { throw 'Redeploy failed. The production variable is saved.' }
  $chart = Invoke-RestMethod -Uri 'https://syncbeatt.vercel.app/api/discovery' -TimeoutSec 30
  if ($chart.curated -ne $true) { throw 'The chart service has not returned model picks. Check Groq quota and model availability.' }
  Write-Output "Groq curation is active for the shared chart ($($chart.songs.Count) tracks)."
} finally {
  $key = $null
  Pop-Location
}
