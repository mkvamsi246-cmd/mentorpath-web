$ErrorActionPreference = "Stop"

if (-not (Test-Path ".env.production")) {
  Write-Error "Missing .env.production in project root."
  exit 1
}

$envContent = Get-Content ".env.production" -Raw
if ($envContent -match "PASTE_") {
  Write-Error "Please replace all PASTE_* placeholders in .env.production with your real Firebase config first."
  exit 1
}

$hadEnvLocal = Test-Path ".env.local"
if ($hadEnvLocal) {
  Move-Item ".env.local" ".env.local.bak" -Force
}

try {
  Write-Host "Building Next.js static export into out/ using .env.production..."
  npm run build
  if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
  }
  Write-Host "Build complete! Run: firebase deploy --only `"firestore:rules,hosting`""
} finally {
  if ($hadEnvLocal -and (Test-Path ".env.local.bak")) {
    Move-Item ".env.local.bak" ".env.local" -Force
  }
}
