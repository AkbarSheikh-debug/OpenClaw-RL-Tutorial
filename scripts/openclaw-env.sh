#!/bin/bash
# Source this file to set up OpenClaw environment variables
# Usage: source scripts/openclaw-env.sh
#
# Or add to ~/.zshrc:
#   source ~/path/to/openclaw-rl-tutorial/scripts/openclaw-env.sh

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" &>/dev/null && pwd)"
PROJECT_DIR="$(cd -- "${SCRIPT_DIR}/.." &>/dev/null && pwd)"

# Use Node 22 if available (installed via fnm/nvm/direct download)
if command -v node &>/dev/null && [[ "$(node -v)" == v22* ]]; then
    : # Node 22 already in PATH
elif [ -d "$HOME/.fnm/node-versions" ]; then
    eval "$(fnm env)"
fi

# Point OpenClaw to the project-local config
export OPENCLAW_STATE_DIR="${PROJECT_DIR}/.openclaw"
export OPENCLAW_CONFIG_PATH="${PROJECT_DIR}/.openclaw/openclaw.json"
