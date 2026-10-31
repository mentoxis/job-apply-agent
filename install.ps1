# Installer for Windows (PowerShell). Run from the repo folder:
#   powershell -ExecutionPolicy Bypass -File .\install.ps1
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

function Fail($message) { Write-Host $message -ForegroundColor Red; exit 1 }

Write-Host "`n1/4 Checking Node.js" -ForegroundColor Cyan
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Fail "Node.js 18+ is required. Install the LTS from https://nodejs.org and run this again." }
$major = [int](node -p 'process.versions.node.split(".")[0]')
if ($major -lt 18) { Fail "Node.js $major found; version 18 or newer is required." }

Write-Host "`n2/4 Checking Claude Code" -ForegroundColor Cyan
if (-not (Get-Command claude -ErrorAction SilentlyContinue)) {
  $answer = Read-Host "Claude Code is not installed. Install it now with npm? [Y/n]"
  if ($answer -eq '' -or $answer -match '^[Yy]') { npm install -g @anthropic-ai/claude-code }
  else { Fail "Install Claude Code (https://docs.anthropic.com/en/docs/claude-code/setup), then run this again." }
}

Write-Host "`n3/4 Checking Google Chrome" -ForegroundColor Cyan
node -e 'import("./scripts/render-pdf.mjs").then(m => process.exit(m.findChrome() ? 0 : 1))'
if ($LASTEXITCODE -ne 0) { Fail "Google Chrome is required. Install it from https://www.google.com/chrome and run this again." }
npx -y @playwright/mcp@0.0.83 --version | Out-Null

Write-Host "`n4/4 Creating your private data folder" -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path data\resumes, job | Out-Null
Write-Host "Your information will be stored only in $PSScriptRoot\data (never uploaded to git)."

Write-Host "`nAll set! Starting the setup interview..." -ForegroundColor Green
Write-Host "(If Claude asks to trust this folder or enable the 'playwright' MCP server, choose Yes.)"
claude "/setup"
