#!/usr/bin/env bash
# Installer for macOS / Linux. Run from the repo folder:  ./install.sh
set -euo pipefail
cd "$(dirname "$0")"

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
fail() { printf '\n\033[31m%s\033[0m\n' "$*"; exit 1; }

say "1/4 Checking Node.js"
if ! command -v node >/dev/null 2>&1; then
  fail "Node.js 18+ is required. Install it from https://nodejs.org (LTS), then run ./install.sh again."
fi
major=$(node -p 'process.versions.node.split(".")[0]')
[ "$major" -ge 18 ] || fail "Node.js $major found; version 18 or newer is required (https://nodejs.org)."
echo "Node.js $(node --version) OK"

say "2/4 Checking Claude Code"
if ! command -v claude >/dev/null 2>&1; then
  read -r -p "Claude Code is not installed. Install it now with npm? [Y/n] " answer
  if [[ "${answer:-Y}" =~ ^[Yy]$ ]]; then
    npm install -g @anthropic-ai/claude-code || fail "npm install failed. See https://docs.anthropic.com/en/docs/claude-code/setup"
  else
    fail "Install Claude Code (https://docs.anthropic.com/en/docs/claude-code/setup), then run ./install.sh again."
  fi
fi
echo "Claude Code $(claude --version 2>/dev/null || echo installed) OK"

say "3/4 Checking Google Chrome and preparing the agent browser"
if ! node -e 'import("./scripts/render-pdf.mjs").then(m => process.exit(m.findChrome() ? 0 : 1))'; then
  fail "Google Chrome is required. Install it from https://www.google.com/chrome and run ./install.sh again."
fi
npx -y @playwright/mcp@0.0.83 --version >/dev/null && echo "Browser automation ready"

say "4/4 Creating your private data folder"
mkdir -p data/resumes job
chmod 700 data
echo "Your information will be stored only in $(pwd)/data (never uploaded to git)."

say "All set! Starting the setup interview in Claude Code..."
echo "(If Claude asks to trust this folder or enable the 'playwright' MCP server, choose Yes.)"
if [ -t 0 ]; then
  exec claude "/setup"
else
  echo "Run:  cd \"$(pwd)\" && claude \"/setup\""
fi
