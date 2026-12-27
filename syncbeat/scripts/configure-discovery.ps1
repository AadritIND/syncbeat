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
  $key | vercel.cmd env add GROQ_API_KEY production --sensitive --yes
  if ($LASTEXITCODE) { throw 'Could not add the production variable. Check Vercel access and whether it already exists.' }
  Write-Output 'Key installed. Redeploy the production website to activate the variable.'
} finally {
  $key = $null
  Pop-Location
}
