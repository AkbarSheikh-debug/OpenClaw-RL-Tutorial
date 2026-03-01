#!/bin/bash
# =============================================================================
# OpenClaw-RL RunPod Deployment Script (3x H100 80GB)
# =============================================================================
# Usage: Copy this to your RunPod pod and run:
#   bash deploy.sh setup     # Step 1: Clone repo + download model
#   bash deploy.sh launch    # Step 2: Start the RL training server
#   bash deploy.sh test      # Step 3: Verify everything works
#   bash deploy.sh chat      # Step 4: Interactive chat (Python)
#   bash deploy.sh stop      # Shut down Ray + server
# =============================================================================

set -e

# ---- Configuration ----
WORKSPACE="/workspace"
REPO_DIR="${WORKSPACE}/OpenClaw-RL"
MODEL_DIR="${WORKSPACE}/models/Qwen3-4B-Thinking-2507"
CKPT_DIR="${REPO_DIR}/ckpt/qwen3-4b-openclaw-rl"
RESULTS_DIR="${REPO_DIR}/openclaw-rl/results"
API_PORT="30000"
SGLANG_API_KEY="${SGLANG_API_KEY:-my-openclaw-rl-key-2024}"

export SGLANG_API_KEY

# ---- Colors ----
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

log()  { echo -e "${GREEN}[OpenClaw-RL]${NC} $1"; }
warn() { echo -e "${YELLOW}[WARNING]${NC} $1"; }
err()  { echo -e "${RED}[ERROR]${NC} $1"; }

# =============================================================================
# SETUP: Clone repo + download model
# =============================================================================
cmd_setup() {
    log "Starting setup..."

    # Check GPUs
    GPU_COUNT=$(nvidia-smi -L | wc -l)
    log "Detected ${GPU_COUNT} GPUs"
    nvidia-smi --query-gpu=name,memory.total --format=csv,noheader
    echo ""

    if [ "$GPU_COUNT" -lt 3 ]; then
        err "Need at least 3 GPUs, found ${GPU_COUNT}"
        exit 1
    fi

    # Clone repo
    if [ -d "${REPO_DIR}/.git" ]; then
        log "Repo already cloned, pulling latest..."
        cd "${REPO_DIR}" && git pull
    else
        log "Cloning OpenClaw-RL..."
        cd "${WORKSPACE}"
        git clone https://github.com/Gen-Verse/OpenClaw-RL.git
    fi

    # Download model
    if [ -d "${MODEL_DIR}" ] && [ -f "${MODEL_DIR}/config.json" ]; then
        log "Model already downloaded at ${MODEL_DIR}"
    else
        log "Downloading Qwen3-4B-Thinking-2507 (~8 GB)..."
        pip install -q huggingface-hub 2>/dev/null
        huggingface-cli download Qwen/Qwen3-4B-Thinking-2507 \
            --local-dir "${MODEL_DIR}"
    fi

    # Create directories
    mkdir -p "${CKPT_DIR}"
    mkdir -p "${RESULTS_DIR}"

    # Copy 4-GPU launch script
    log "Installing 4-GPU launch script..."
    cp "${REPO_DIR}/openclaw-rl/run_4gpu.sh" "${REPO_DIR}/openclaw-rl/run_4gpu.sh.bak" 2>/dev/null || true

    log ""
    log "============================================"
    log "  Setup complete!"
    log "============================================"
    log "  Repo:   ${REPO_DIR}"
    log "  Model:  ${MODEL_DIR}"
    log "  Ckpts:  ${CKPT_DIR}"
    log "  Logs:   ${RESULTS_DIR}"
    log ""
    log "  Next: bash deploy.sh launch"
    log "============================================"
}

# =============================================================================
# LAUNCH: Start the RL training server
# =============================================================================
cmd_launch() {
    log "Launching OpenClaw-RL training server (3x GPU)..."

    if [ ! -d "${REPO_DIR}/.git" ]; then
        err "Repo not found. Run 'bash deploy.sh setup' first."
        exit 1
    fi

    if [ ! -f "${MODEL_DIR}/config.json" ]; then
        err "Model not found at ${MODEL_DIR}. Run 'bash deploy.sh setup' first."
        exit 1
    fi

    # Check if run_4gpu.sh exists
    if [ ! -f "${REPO_DIR}/openclaw-rl/run_4gpu.sh" ]; then
        err "run_4gpu.sh not found. Make sure it's in ${REPO_DIR}/openclaw-rl/"
        exit 1
    fi

    export SGLANG_API_KEY="${SGLANG_API_KEY}"

    log "API Key: ${SGLANG_API_KEY}"
    log "Server will be at: http://0.0.0.0:${API_PORT}/v1"
    log "Ray dashboard at:  http://0.0.0.0:8265"
    log ""
    log "Starting... (this takes 3-5 minutes)"
    log ""

    cd "${REPO_DIR}/slime"
    bash ../openclaw-rl/run_4gpu.sh
}

# =============================================================================
# TEST: Verify the server is running
# =============================================================================
cmd_test() {
    log "Running verification tests..."
    echo ""
    PASS=0
    FAIL=0

    # Test 1: Health check
    echo -n "  [1/4] Health check... "
    if curl -sf http://localhost:${API_PORT}/healthz > /dev/null 2>&1; then
        echo -e "${GREEN}PASS${NC}"
        ((PASS++))
    else
        echo -e "${RED}FAIL${NC} (server not responding)"
        ((FAIL++))
    fi

    # Test 2: List models
    echo -n "  [2/4] List models... "
    MODELS=$(curl -sf http://localhost:${API_PORT}/v1/models \
        -H "Authorization: Bearer ${SGLANG_API_KEY}" 2>/dev/null)
    if echo "$MODELS" | grep -q "qwen3-4b"; then
        echo -e "${GREEN}PASS${NC}"
        ((PASS++))
    else
        echo -e "${RED}FAIL${NC} (model not found)"
        ((FAIL++))
    fi

    # Test 3: Chat completion
    echo -n "  [3/4] Chat completion... "
    RESPONSE=$(curl -sf http://localhost:${API_PORT}/v1/chat/completions \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer ${SGLANG_API_KEY}" \
        -d '{
            "model": "qwen3-4b",
            "messages": [{"role": "user", "content": "What is 2+2? Answer with just the number."}],
            "temperature": 0.1,
            "max_tokens": 64
        }' 2>/dev/null)
    if echo "$RESPONSE" | grep -q "choices"; then
        echo -e "${GREEN}PASS${NC}"
        CONTENT=$(echo "$RESPONSE" | python3 -c "import sys,json; print(json.load(sys.stdin)['choices'][0]['message']['content'][:100])" 2>/dev/null || echo "(parse error)")
        echo "         Response: ${CONTENT}"
        ((PASS++))
    else
        echo -e "${RED}FAIL${NC} (no response)"
        ((FAIL++))
    fi

    # Test 4: GPU utilization
    echo -n "  [4/4] GPU utilization... "
    GPU_UTIL=$(nvidia-smi --query-gpu=utilization.gpu --format=csv,noheader,nounits | head -1)
    if [ -n "$GPU_UTIL" ]; then
        echo -e "${GREEN}PASS${NC} (GPU 0: ${GPU_UTIL}%)"
        ((PASS++))
    else
        echo -e "${RED}FAIL${NC}"
        ((FAIL++))
    fi

    echo ""
    log "Results: ${PASS} passed, ${FAIL} failed"

    if [ "$FAIL" -eq 0 ]; then
        log ""
        log "============================================"
        log "  All tests passed! Server is ready."
        log "============================================"
        log "  API: http://localhost:${API_PORT}/v1"
        log "  Ray: http://localhost:8265"
        log ""
        log "  Next: bash deploy.sh chat"
        log "============================================"
    else
        warn "Some tests failed. Check server logs."
    fi
}

# =============================================================================
# CHAT: Interactive chat session
# =============================================================================
cmd_chat() {
    log "Starting interactive chat..."
    log "API: http://localhost:${API_PORT}/v1"
    log "Type 'quit' to exit, 'newsession' to start a new conversation"
    echo ""

    python3 << 'CHATSCRIPT'
import os, json, uuid, sys
try:
    from openai import OpenAI
except ImportError:
    print("Installing openai package...")
    os.system("pip install -q openai")
    from openai import OpenAI

api_key = os.environ.get("SGLANG_API_KEY", "my-openclaw-rl-key-2024")
port = os.environ.get("API_PORT", "30000")

client = OpenAI(base_url=f"http://localhost:{port}/v1", api_key=api_key)
messages = []
session_id = str(uuid.uuid4())
turn = 0

print(f"Session: {session_id[:8]}...")
print("=" * 50)

while True:
    try:
        user_input = input("\nYou: ").strip()
    except (EOFError, KeyboardInterrupt):
        print("\nGoodbye!")
        break

    if not user_input:
        continue
    if user_input.lower() == "quit":
        print("Goodbye!")
        break
    if user_input.lower() == "newsession":
        messages = []
        session_id = str(uuid.uuid4())
        turn = 0
        print(f"\nNew session: {session_id[:8]}...")
        continue

    messages.append({"role": "user", "content": user_input})
    turn += 1

    try:
        response = client.chat.completions.create(
            model="qwen3-4b",
            messages=messages,
            temperature=0.6,
            max_tokens=2048,
            extra_headers={
                "X-Session-Id": session_id,
                "X-Turn-Type": "main",
            },
        )
        assistant_msg = response.choices[0].message.content
        messages.append({"role": "assistant", "content": assistant_msg})
        print(f"\nAI: {assistant_msg}")
        print(f"\n  [Turn {turn} | Session {session_id[:8]}]")
    except Exception as e:
        print(f"\nError: {e}")
        messages.pop()  # Remove failed user message
CHATSCRIPT
}

# =============================================================================
# STOP: Shut down everything
# =============================================================================
cmd_stop() {
    log "Shutting down OpenClaw-RL..."
    pkill -9 sglang 2>/dev/null || true
    sleep 2
    ray stop --force 2>/dev/null || true
    pkill -9 ray 2>/dev/null || true
    pkill -9 python 2>/dev/null || true
    log "Server stopped."
    log ""
    warn "Don't forget to stop/terminate the pod in RunPod console to stop billing!"
}

# =============================================================================
# MONITOR: Watch training logs
# =============================================================================
cmd_monitor() {
    LOGFILE="${RESULTS_DIR}/qwen3_4b_record.jsonl"
    if [ -f "$LOGFILE" ]; then
        log "Watching training logs (Ctrl+C to stop)..."
        log "File: ${LOGFILE}"
        echo ""
        tail -f "$LOGFILE" | python3 -c "
import sys, json
for line in sys.stdin:
    try:
        d = json.loads(line)
        score = d.get('score', 'N/A')
        ts = d.get('timestamp', '')
        print(f'[{ts}] Score: {score} | {json.dumps(d)[:120]}...')
    except:
        print(line.rstrip())
"
    else
        warn "No log file yet at ${LOGFILE}"
        log "Start the server first with: bash deploy.sh launch"
    fi
}

# =============================================================================
# BENCHMARK: Before/after test for tutorial
# =============================================================================
cmd_benchmark() {
    BENCH_DIR="${RESULTS_DIR}/benchmark"
    mkdir -p "${BENCH_DIR}"
    TIMESTAMP=$(date +%Y%m%d_%H%M%S)
    OUTPUT="${BENCH_DIR}/benchmark_${TIMESTAMP}.jsonl"

    log "Running benchmark (10 test prompts)..."
    log "Output: ${OUTPUT}"
    echo ""

    python3 << BENCHSCRIPT
import os, json, time
try:
    from openai import OpenAI
except ImportError:
    os.system("pip install -q openai")
    from openai import OpenAI

api_key = os.environ.get("SGLANG_API_KEY", "my-openclaw-rl-key-2024")
client = OpenAI(base_url="http://localhost:30000/v1", api_key=api_key)

prompts = [
    "Explain quicksort in simple terms.",
    "Write a haiku about machine learning.",
    "What are the pros and cons of Python vs Rust?",
    "Explain the concept of recursion to a 10-year-old.",
    "Write a Python function to check if a string is a palindrome.",
    "What is reinforcement learning and why does it matter?",
    "Summarize the key ideas of the Attention Is All You Need paper.",
    "Explain Docker containers in one paragraph.",
    "What are three common mistakes beginners make in Git?",
    "Write a brief comparison of REST vs GraphQL APIs.",
]

output_file = "${OUTPUT}"
with open(output_file, "w") as f:
    for i, prompt in enumerate(prompts, 1):
        print(f"  [{i}/10] {prompt[:50]}...")
        try:
            start = time.time()
            resp = client.chat.completions.create(
                model="qwen3-4b",
                messages=[{"role": "user", "content": prompt}],
                temperature=0.6,
                max_tokens=1024,
            )
            elapsed = time.time() - start
            content = resp.choices[0].message.content
            record = {
                "prompt": prompt,
                "response": content,
                "latency_s": round(elapsed, 2),
                "tokens": resp.usage.completion_tokens if resp.usage else None,
            }
            f.write(json.dumps(record) + "\n")
            print(f"         Done ({elapsed:.1f}s, {len(content)} chars)")
        except Exception as e:
            print(f"         Error: {e}")
            f.write(json.dumps({"prompt": prompt, "error": str(e)}) + "\n")

print(f"\nBenchmark saved to: {output_file}")
BENCHSCRIPT
}

# =============================================================================
# Main dispatch
# =============================================================================
case "${1:-help}" in
    setup)     cmd_setup ;;
    launch)    cmd_launch ;;
    test)      cmd_test ;;
    chat)      cmd_chat ;;
    stop)      cmd_stop ;;
    monitor)   cmd_monitor ;;
    benchmark) cmd_benchmark ;;
    help|*)
        echo ""
        echo "OpenClaw-RL RunPod Deployment (3-4x H100)"
        echo "========================================"
        echo ""
        echo "Usage: bash deploy.sh <command>"
        echo ""
        echo "Commands:"
        echo "  setup      Clone repo + download Qwen3-4B model"
        echo "  launch     Start the RL training server"
        echo "  test       Verify server is running correctly"
        echo "  chat       Interactive chat session"
        echo "  monitor    Watch training logs in real-time"
        echo "  benchmark  Run 10 test prompts (before/after comparison)"
        echo "  stop       Shut down server + Ray cluster"
        echo ""
        echo "Typical workflow:"
        echo "  1. bash deploy.sh setup"
        echo "  2. bash deploy.sh launch    (wait 3-5 min)"
        echo "  3. bash deploy.sh test"
        echo "  4. bash deploy.sh benchmark  (save 'before' results)"
        echo "  5. bash deploy.sh chat       (have 30-50 conversations)"
        echo "  6. bash deploy.sh benchmark  (save 'after' results)"
        echo "  7. bash deploy.sh stop"
        echo ""
        ;;
esac
