#!/bin/bash
# =============================================================================
# OpenClaw-RL Setup — single consumer GPU (e.g. RTX 5080 16GB + Ryzen 9950X)
# =============================================================================
# Alternative to scripts/setup.sh (which requires 3-4x H100 80GB). This sets
# up a local venv, installs torch for your CUDA driver + the local/ package's
# dependencies, and downloads Qwen3-4B-Thinking-2507.
#
# Run this from the repo root:
#   bash scripts/setup_local.sh
# =============================================================================

set -e

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

log()  { echo -e "${GREEN}[setup-local]${NC} $1"; }
warn() { echo -e "${YELLOW}[warn]${NC} $1"; }
err()  { echo -e "${RED}[error]${NC} $1"; exit 1; }

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" &>/dev/null && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." &>/dev/null && pwd)"
cd "${REPO_ROOT}"

MODEL_DIR="${REPO_ROOT}/local/models/Qwen3-4B-Thinking-2507"
VENV_DIR="${REPO_ROOT}/.venv-local"

# --- Verify environment ---
log "Checking environment..."
python3 --version || err "Python3 not found."

if ! command -v nvidia-smi &>/dev/null; then
    err "nvidia-smi not found. This path needs an NVIDIA GPU with drivers installed."
fi
nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader
GPU_MEM_MB=$(nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits | head -1)
if [ "${GPU_MEM_MB}" -lt 12000 ]; then
    warn "GPU has ${GPU_MEM_MB}MB VRAM. This setup targets 16GB (RTX 5080)."
    warn "Below 12GB you'll likely need to shrink MAX_SEQ_LENGTH / MAX_RESPONSE_LENGTH further (see README)."
fi

# --- Create venv ---
if [ ! -d "${VENV_DIR}" ]; then
    log "Creating virtualenv at ${VENV_DIR}..."
    python3 -m venv "${VENV_DIR}"
fi
# shellcheck disable=SC1091
source "${VENV_DIR}/bin/activate"
pip install -q --upgrade pip

# --- Install torch matching the local CUDA driver ---
CUDA_VER=$(nvidia-smi --query-gpu=driver_version --format=csv,noheader | head -1)
log "Driver version: ${CUDA_VER}"
log "Installing PyTorch (cu124 wheel index — override manually if your driver needs a different CUDA build)..."
pip install -q torch --index-url https://download.pytorch.org/whl/cu124 \
    || warn "torch install from cu124 index failed — install manually for your CUDA version from https://pytorch.org/get-started/locally/ then re-run this script."

python3 -c "import torch; print('[setup-local] torch', torch.__version__, 'cuda available:', torch.cuda.is_available())" \
    || err "torch import failed after install."
python3 -c "import torch; assert torch.cuda.is_available()" \
    || err "torch.cuda.is_available() is False. Fix your CUDA/driver setup before continuing."

# --- Install the rest ---
log "Installing local/requirements.txt..."
pip install -q -r "${REPO_ROOT}/local/requirements.txt"
pip install -q huggingface-hub

# --- Download model ---
if [ -f "${MODEL_DIR}/config.json" ]; then
    log "Model already downloaded at ${MODEL_DIR}"
else
    log "Downloading Qwen3-4B-Thinking-2507 (~8 GB)..."
    huggingface-cli download Qwen/Qwen3-4B-Thinking-2507 --local-dir "${MODEL_DIR}"
fi

# --- Create directories ---
mkdir -p "${REPO_ROOT}/local/ckpt/qwen3-4b-local-rl"
mkdir -p "${REPO_ROOT}/local/results"

echo ""
log "============================================"
log "  Setup complete!"
log "============================================"
log "  Venv:        ${VENV_DIR}"
log "  Model:       ${MODEL_DIR}"
log "  Checkpoints: ${REPO_ROOT}/local/ckpt/qwen3-4b-local-rl"
log "  Results:     ${REPO_ROOT}/local/results"
log ""
log "  Next steps:"
log "    export SGLANG_API_KEY=\"pick-any-secret-key\""
log "    bash scripts/run_local.sh launch"
log "============================================"
