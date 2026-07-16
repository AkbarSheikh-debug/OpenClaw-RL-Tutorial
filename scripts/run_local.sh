#!/bin/bash
# =============================================================================
# OpenClaw-RL — single consumer GPU orchestrator (alternative to deploy.sh)
# =============================================================================
# Usage:
#   bash scripts/run_local.sh launch     # Step 1: start the local server (+ metrics)
#   bash scripts/run_local.sh test       # Step 2: verify everything works
#   bash scripts/run_local.sh chat       # Step 3: interactive chat
#   bash scripts/run_local.sh benchmark  # Step 4: before/after benchmark
#   bash scripts/run_local.sh monitor    # Watch training + server logs
#   bash scripts/run_local.sh stop       # Shut down server + metrics
#
# Requires: bash scripts/setup_local.sh has already been run.
# =============================================================================

set -e

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" &>/dev/null && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." &>/dev/null && pwd)"
cd "${REPO_ROOT}"

VENV_DIR="${REPO_ROOT}/.venv-local"
MODEL_DIR="${REPO_ROOT}/local/models/Qwen3-4B-Thinking-2507"
RESULTS_DIR="${REPO_ROOT}/local/results"
PID_DIR="${REPO_ROOT}/local/run"
API_PORT="${API_PORT:-30000}"
METRICS_PORT="${METRICS_PORT:-8080}"
SGLANG_API_KEY="${SGLANG_API_KEY:-my-openclaw-rl-key-2024}"

export SGLANG_API_KEY
export LOCAL_MODEL_PATH="${LOCAL_MODEL_PATH:-${MODEL_DIR}}"
export HOST="0.0.0.0"
export PORT="${API_PORT}"
export SERVED_MODEL_NAME="qwen3-4b"
export OPENCLAW_RECORD_ENABLED="${OPENCLAW_RECORD_ENABLED:-1}"
export OPENCLAW_RECORD_FILE="${OPENCLAW_RECORD_FILE:-${RESULTS_DIR}/qwen3_4b_record.jsonl}"
export PRM_ENABLE="${PRM_ENABLE:-1}"
export PRM_M="${PRM_M:-3}"
export LOCAL_BATCH_SIZE="${LOCAL_BATCH_SIZE:-8}"
export LOCAL_CKPT_DIR="${LOCAL_CKPT_DIR:-${REPO_ROOT}/local/ckpt/qwen3-4b-local-rl}"
export LOCAL_TRAIN_LOG="${LOCAL_TRAIN_LOG:-${RESULTS_DIR}/train_log.jsonl}"
export MAX_SEQ_LENGTH="${MAX_SEQ_LENGTH:-8192}"
export MAX_RESPONSE_LENGTH="${MAX_RESPONSE_LENGTH:-1536}"
export BENCHMARK_RESULTS_DIR="${RESULTS_DIR}/benchmark"

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

log()  { echo -e "${GREEN}[local]${NC} $1"; }
warn() { echo -e "${YELLOW}[warn]${NC} $1"; }
err()  { echo -e "${RED}[error]${NC} $1"; }

activate_venv() {
    if [ ! -d "${VENV_DIR}" ]; then
        err "Virtualenv not found at ${VENV_DIR}. Run 'bash scripts/setup_local.sh' first."
        exit 1
    fi
    # shellcheck disable=SC1091
    source "${VENV_DIR}/bin/activate"
}

# =============================================================================
# LAUNCH
# =============================================================================
cmd_launch() {
    activate_venv
    if [ ! -f "${MODEL_DIR}/config.json" ]; then
        err "Model not found at ${MODEL_DIR}. Run 'bash scripts/setup_local.sh' first."
        exit 1
    fi

    mkdir -p "${RESULTS_DIR}" "${PID_DIR}"

    log "API Key: ${SGLANG_API_KEY}"
    log "Server: http://localhost:${API_PORT}/v1"
    log "Batch size (turns per GRPO step): ${LOCAL_BATCH_SIZE}"
    log "Loading model + starting server (this can take a couple minutes)..."

    nohup python3 -m uvicorn local.server:app --host 0.0.0.0 --port "${API_PORT}" \
        > "${RESULTS_DIR}/server.log" 2>&1 &
    echo $! > "${PID_DIR}/server.pid"
    log "Server PID $(cat "${PID_DIR}/server.pid") — logs: ${RESULTS_DIR}/server.log"

    log "Starting metrics server on :${METRICS_PORT} (for the dashboard)..."
    OPENCLAW_LOG_PATH="${OPENCLAW_RECORD_FILE}" \
    OPENCLAW_PRM_PATH="${OPENCLAW_RECORD_FILE%.jsonl}_prm.jsonl" \
    OPENCLAW_BATCH_SIZE="${LOCAL_BATCH_SIZE}" \
    nohup python3 -m uvicorn pod-server.metrics_server:app --host 0.0.0.0 --port "${METRICS_PORT}" \
        > "${RESULTS_DIR}/metrics.log" 2>&1 &
    echo $! > "${PID_DIR}/metrics.pid"
    log "Metrics PID $(cat "${PID_DIR}/metrics.pid") — logs: ${RESULTS_DIR}/metrics.log"

    log ""
    log "Waiting for the model to load (tailing server.log, Ctrl+C to stop watching — server keeps running)..."
    ( tail -n +1 -f "${RESULTS_DIR}/server.log" & TAIL_PID=$!; \
      until curl -sf "http://localhost:${API_PORT}/healthz" > /dev/null 2>&1; do sleep 2; done; \
      kill "${TAIL_PID}" 2>/dev/null ) || true
    log "Server is up. Next: bash scripts/run_local.sh test"
}

# =============================================================================
# TEST
# =============================================================================
cmd_test() {
    log "Running verification tests..."
    echo ""
    PASS=0
    FAIL=0

    echo -n "  [1/4] Health check... "
    if curl -sf "http://localhost:${API_PORT}/healthz" > /dev/null 2>&1; then
        echo -e "${GREEN}PASS${NC}"; ((PASS++))
    else
        echo -e "${RED}FAIL${NC} (server not responding — is it still loading? check local/results/server.log)"; ((FAIL++))
    fi

    echo -n "  [2/4] List models... "
    MODELS=$(curl -sf "http://localhost:${API_PORT}/v1/models" -H "Authorization: Bearer ${SGLANG_API_KEY}" 2>/dev/null)
    if echo "$MODELS" | grep -q "qwen3-4b"; then
        echo -e "${GREEN}PASS${NC}"; ((PASS++))
    else
        echo -e "${RED}FAIL${NC} (model not found)"; ((FAIL++))
    fi

    echo -n "  [3/4] Chat completion... "
    RESPONSE=$(curl -sf "http://localhost:${API_PORT}/v1/chat/completions" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer ${SGLANG_API_KEY}" \
        -d '{"model":"qwen3-4b","messages":[{"role":"user","content":"What is 2+2? Answer with just the number."}],"temperature":0.1,"max_tokens":64}' 2>/dev/null)
    if echo "$RESPONSE" | grep -q "choices"; then
        echo -e "${GREEN}PASS${NC}"
        CONTENT=$(echo "$RESPONSE" | python3 -c "import sys,json; print(json.load(sys.stdin)['choices'][0]['message']['content'][:100])" 2>/dev/null || echo "(parse error)")
        echo "         Response: ${CONTENT}"
        ((PASS++))
    else
        echo -e "${RED}FAIL${NC} (no response)"; ((FAIL++))
    fi

    echo -n "  [4/4] GPU utilization... "
    GPU_UTIL=$(nvidia-smi --query-gpu=utilization.gpu --format=csv,noheader,nounits 2>/dev/null | head -1)
    if [ -n "$GPU_UTIL" ]; then
        echo -e "${GREEN}PASS${NC} (GPU: ${GPU_UTIL}%)"; ((PASS++))
    else
        echo -e "${RED}FAIL${NC}"; ((FAIL++))
    fi

    echo ""
    log "Results: ${PASS} passed, ${FAIL} failed"
}

# =============================================================================
# CHAT / BENCHMARK — reuse the existing pod-agnostic clients unchanged
# =============================================================================
cmd_chat() {
    activate_venv
    python3 "${SCRIPT_DIR}/chat.py" --base-url "http://localhost:${API_PORT}/v1"
}

cmd_benchmark() {
    activate_venv
    python3 "${SCRIPT_DIR}/benchmark.py" "${2:-before}" --base-url "http://localhost:${API_PORT}/v1"
}

# =============================================================================
# MONITOR
# =============================================================================
cmd_monitor() {
    log "Tailing server + training logs (Ctrl+C to stop watching)..."
    tail -n 50 -f "${RESULTS_DIR}/server.log" "${LOCAL_TRAIN_LOG}" 2>/dev/null
}

# =============================================================================
# STOP
# =============================================================================
cmd_stop() {
    for name in server metrics; do
        pidfile="${PID_DIR}/${name}.pid"
        if [ -f "$pidfile" ]; then
            pid=$(cat "$pidfile")
            if kill "$pid" 2>/dev/null; then
                log "Stopped ${name} (PID ${pid})"
            fi
            rm -f "$pidfile"
        fi
    done
    pkill -f "uvicorn local.server:app" 2>/dev/null || true
    pkill -f "uvicorn pod-server.metrics_server:app" 2>/dev/null || true
    log "Stopped."
}

case "${1:-help}" in
    launch)    cmd_launch ;;
    test)      cmd_test ;;
    chat)      cmd_chat ;;
    benchmark) cmd_benchmark "$@" ;;
    monitor)   cmd_monitor ;;
    stop)      cmd_stop ;;
    *)
        echo "Usage: bash scripts/run_local.sh {launch|test|chat|benchmark|monitor|stop}"
        echo "Run 'bash scripts/setup_local.sh' first if you haven't already."
        ;;
esac
