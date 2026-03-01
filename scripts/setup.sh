#!/bin/bash
# =============================================================================
# OpenClaw-RL Setup Script for RunPod
# =============================================================================
# Run this once after creating your pod:
#   bash setup.sh
#
# Prerequisites:
#   - RunPod pod with 3-4x H100 80GB
#   - Container image: slimerl/slime:latest
#   - Start command: bash -c "sleep infinity"
#   - Network volume mounted at /workspace
# =============================================================================

set -e

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

log()  { echo -e "${GREEN}[setup]${NC} $1"; }
warn() { echo -e "${YELLOW}[warn]${NC} $1"; }
err()  { echo -e "${RED}[error]${NC} $1"; exit 1; }

WORKSPACE="/workspace"
REPO_DIR="${WORKSPACE}/OpenClaw-RL"
MODEL_DIR="${WORKSPACE}/models/Qwen3-4B-Thinking-2507"

# --- Verify environment ---
log "Checking environment..."

python3 --version || err "Python3 not found. Are you using slimerl/slime:latest?"

GPU_COUNT=$(nvidia-smi -L 2>/dev/null | wc -l)
if [ "$GPU_COUNT" -lt 3 ]; then
    err "Need at least 3 GPUs, found ${GPU_COUNT}"
fi
log "Found ${GPU_COUNT} GPUs"
nvidia-smi --query-gpu=name,memory.total --format=csv,noheader
echo ""

# Verify key packages are available (they should be in the Docker image)
python3 -c "import sglang" 2>/dev/null || err "sglang not found. Use slimerl/slime:latest image."
python3 -c "import ray" 2>/dev/null || err "ray not found. Use slimerl/slime:latest image."
python3 -c "import transformer_engine" 2>/dev/null || err "transformer_engine not found. Use slimerl/slime:latest image."
log "All required packages present"

# --- Clone repo ---
if [ -d "${REPO_DIR}/.git" ]; then
    log "Repo already cloned at ${REPO_DIR}, pulling latest..."
    cd "${REPO_DIR}" && git pull
else
    log "Cloning OpenClaw-RL..."
    cd "${WORKSPACE}"
    git clone https://github.com/Gen-Verse/OpenClaw-RL.git
fi

# --- Download model ---
if [ -d "${MODEL_DIR}" ] && [ -f "${MODEL_DIR}/config.json" ]; then
    log "Model already downloaded at ${MODEL_DIR}"
else
    log "Downloading Qwen3-4B-Thinking-2507 (~8 GB)..."
    huggingface-cli download Qwen/Qwen3-4B-Thinking-2507 \
        --local-dir "${MODEL_DIR}"
fi

# --- Create directories ---
mkdir -p "${REPO_DIR}/ckpt/qwen3-4b-openclaw-rl"
mkdir -p "${REPO_DIR}/openclaw-rl/results"

# --- Generate launch scripts ---
ORIGINAL="${REPO_DIR}/openclaw-rl/run_qwen3_4b_openclaw_rl.sh"

if [ ! -f "$ORIGINAL" ]; then
    err "Original launch script not found at ${ORIGINAL}. Is the repo cloned correctly?"
fi

# --- 4-GPU script ---
log "Generating 4-GPU launch script..."
cp "${ORIGINAL}" "${REPO_DIR}/openclaw-rl/run_4gpu.sh"
SCRIPT="${REPO_DIR}/openclaw-rl/run_4gpu.sh"

sed -i 's|NUM_GPUS:-8|NUM_GPUS:-4|' "$SCRIPT"
sed -i 's|ACTOR_GPUS:-4|ACTOR_GPUS:-2|' "$SCRIPT"
sed -i 's|ROLLOUT_GPUS:-2|ROLLOUT_GPUS:-1|' "$SCRIPT"
sed -i 's|PRM_GPUS:-2|PRM_GPUS:-1|' "$SCRIPT"
sed -i 's|tensor-model-parallel-size 4|tensor-model-parallel-size 2|' "$SCRIPT"
sed -i 's|rollout-num-gpus-per-engine 2|rollout-num-gpus-per-engine 1|' "$SCRIPT"
sed -i 's|prm-num-gpus-per-engine 2|prm-num-gpus-per-engine 1|' "$SCRIPT"
sed -i "s|/absolute/path/to/Qwen3-4B-Thinking-2507|${MODEL_DIR}|g" "$SCRIPT"
sed -i "s|/absolute/path/to/OpenClaw-RL|${REPO_DIR}|g" "$SCRIPT"
sed -i "s|/absolute/path/to/|${WORKSPACE}/|g" "$SCRIPT"
chmod +x "$SCRIPT"

# --- 3-GPU script ---
log "Generating 3-GPU launch script..."
cp "${ORIGINAL}" "${REPO_DIR}/openclaw-rl/run_3gpu.sh"
SCRIPT3="${REPO_DIR}/openclaw-rl/run_3gpu.sh"

sed -i 's|NUM_GPUS:-8|NUM_GPUS:-3|' "$SCRIPT3"
sed -i 's|ACTOR_GPUS:-4|ACTOR_GPUS:-1|' "$SCRIPT3"
sed -i 's|ROLLOUT_GPUS:-2|ROLLOUT_GPUS:-1|' "$SCRIPT3"
sed -i 's|PRM_GPUS:-2|PRM_GPUS:-1|' "$SCRIPT3"
sed -i 's|tensor-model-parallel-size 4|tensor-model-parallel-size 1|' "$SCRIPT3"
sed -i 's|rollout-num-gpus-per-engine 2|rollout-num-gpus-per-engine 1|' "$SCRIPT3"
sed -i 's|prm-num-gpus-per-engine 2|prm-num-gpus-per-engine 1|' "$SCRIPT3"
sed -i "s|/absolute/path/to/Qwen3-4B-Thinking-2507|${MODEL_DIR}|g" "$SCRIPT3"
sed -i "s|/absolute/path/to/OpenClaw-RL|${REPO_DIR}|g" "$SCRIPT3"
sed -i "s|/absolute/path/to/|${WORKSPACE}/|g" "$SCRIPT3"
chmod +x "$SCRIPT3"

# --- Install chat.py ---
log "Installing chat client..."
cat > "${WORKSPACE}/chat.py" << 'CHATEOF'
#!/usr/bin/env python3
"""Interactive multi-turn chat client for OpenClaw-RL."""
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

print(f"OpenClaw-RL Chat | Session: {session_id[:8]}")
print(f"API: http://localhost:{port}/v1")
print("Commands: 'quit' to exit, 'new' to start fresh")
print("=" * 50)

while True:
    try:
        user_input = input("\nYou: ").strip()
    except (EOFError, KeyboardInterrupt):
        print("\nGoodbye!")
        break

    if not user_input:
        continue
    if user_input.lower() in ("quit", "exit"):
        print("Goodbye!")
        break
    if user_input.lower() in ("new", "newsession"):
        messages = []
        session_id = str(uuid.uuid4())
        turn = 0
        print(f"\nNew session: {session_id[:8]}")
        continue

    messages.append({"role": "user", "content": user_input})
    turn += 1

    try:
        response = client.chat.completions.create(
            model="qwen3-4b",
            messages=messages,
            temperature=0.6,
            max_tokens=4096,
            extra_headers={
                "X-Session-Id": session_id,
                "X-Turn-Type": "main",
            },
        )
        content = response.choices[0].message.content or ""
        messages.append({"role": "assistant", "content": content})

        # Show reasoning if present
        reasoning = getattr(response.choices[0].message, "reasoning_content", None)
        if reasoning:
            print(f"\n[Thinking] {reasoning[:200]}...")

        print(f"\nAI: {content}")
        print(f"\n  [Turn {turn} | Session {session_id[:8]}]")
    except Exception as e:
        print(f"\nError: {e}")
        messages.pop()
CHATEOF
chmod +x "${WORKSPACE}/chat.py"

# --- Install benchmark.py ---
log "Installing benchmark tool..."
cat > "${WORKSPACE}/benchmark.py" << 'BENCHEOF'
#!/usr/bin/env python3
"""Before/after benchmark for OpenClaw-RL training."""
import os, json, time, sys

try:
    from openai import OpenAI
except ImportError:
    os.system("pip install -q openai")
    from openai import OpenAI

api_key = os.environ.get("SGLANG_API_KEY", "my-openclaw-rl-key-2024")
port = os.environ.get("API_PORT", "30000")
client = OpenAI(base_url=f"http://localhost:{port}/v1", api_key=api_key)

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

timestamp = time.strftime("%Y%m%d_%H%M%S")
results_dir = "/workspace/OpenClaw-RL/openclaw-rl/results/benchmark"
os.makedirs(results_dir, exist_ok=True)
outfile = f"{results_dir}/benchmark_{timestamp}.jsonl"

label = sys.argv[1] if len(sys.argv) > 1 else "unlabeled"
print(f"Running benchmark: {label}")
print(f"Output: {outfile}")
print(f"API: http://localhost:{port}/v1")
print("=" * 50)

with open(outfile, "w") as f:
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
            content = resp.choices[0].message.content or ""
            record = {
                "label": label,
                "prompt": prompt,
                "response": content,
                "latency_s": round(elapsed, 2),
                "tokens": resp.usage.completion_tokens if resp.usage else None,
                "timestamp": timestamp,
            }
            f.write(json.dumps(record) + "\n")
            print(f"         Done ({elapsed:.1f}s, {len(content)} chars)")
        except Exception as e:
            print(f"         Error: {e}")
            f.write(json.dumps({"label": label, "prompt": prompt, "error": str(e)}) + "\n")

print(f"\nSaved to: {outfile}")
print(f"\nUsage:")
print(f"  Before training: python3 benchmark.py before")
print(f"  After training:  python3 benchmark.py after")
BENCHEOF
chmod +x "${WORKSPACE}/benchmark.py"

# --- Done ---
echo ""
log "============================================"
log "  Setup complete!"
log "============================================"
log "  Repo:       ${REPO_DIR}"
log "  Model:      ${MODEL_DIR}"
log "  Checkpoints: ${REPO_DIR}/ckpt/qwen3-4b-openclaw-rl"
log "  Results:    ${REPO_DIR}/openclaw-rl/results"
log "  Chat:       ${WORKSPACE}/chat.py"
log "  Benchmark:  ${WORKSPACE}/benchmark.py"
log ""
log "  Launch scripts generated:"
log "    4-GPU: ${REPO_DIR}/openclaw-rl/run_4gpu.sh"
log "    3-GPU: ${REPO_DIR}/openclaw-rl/run_3gpu.sh"
log ""
log "  Next steps:"
log "    export SGLANG_API_KEY=\"pick-any-secret-key\""
log "    cd ${REPO_DIR}/slime"
log "    bash ../openclaw-rl/run_4gpu.sh   # or run_3gpu.sh"
log "============================================"
