<p align="center">
  <img src="assets/dashboard.png" alt="OpenClaw-RL Dashboard" width="900"/>
</p>

<h1 align="center">OpenClaw-RL Tutorial</h1>

<p align="center">
  Train an LLM from your own conversations using reinforcement learning — on your own GPUs.
</p>

<p align="center">
  <a href="#quick-start">Quick Start</a> &bull;
  <a href="#running-on-a-single-consumer-gpu-rtx-5080-etc">Single-GPU Alternative</a> &bull;
  <a href="#dashboard">Dashboard</a> &bull;
  <a href="#whatsapp-integration-optional">WhatsApp</a> &bull;
  <a href="#training-details">Training Details</a> &bull;
  <a href="#troubleshooting">Troubleshooting</a>
</p>

---

## What You'll Need

| Requirement | Details |
|-------------|---------|
| **RunPod account** | With access to H100 80GB GPUs |
| **GPUs** | 3-4x NVIDIA H100 80GB (or equivalent) |
| **Cost** | ~$30-45 for a full 3-4 hour session |
| **HuggingFace account** | To download Qwen3-4B model weights |
| **Local machine** | Node.js 18+ (for dashboard), SSH client |

No ML experience required. All scripts are ready to run.

## How It Works

```
You (chat) ──► Rollout GPU (SGLang inference)
                    │
                    ▼
              PRM GPU (scores response quality)
                    │
                    ▼
              Actor GPUs (trains via GRPO)
                    │
                    ▼
              Updated weights ──► Rollout GPU
                    │
                    ▼
              Next response is better ✓
```

**The loop**: You chat → model responds → PRM scores it → GRPO trains on it → model improves → repeat.

Everything runs asynchronously — the model keeps serving while training runs in the background.

## Architecture

| Component | What It Does | Framework | GPU |
|-----------|-------------|-----------|-----|
| **Rollout** | Serves the model via OpenAI-compatible API | SGLang | GPU 2 (or 2-3) |
| **PRM** | Evaluates response quality (3 independent votes) | SGLang | GPU 3 (or 4) |
| **Actor** | Trains model weights using scored responses | Megatron-LM | GPU 0-1 (or 0) |
| **Orchestrator** | Coordinates all components across GPUs | Ray + Slime | — |
| **API Server** | Proxies chat requests, captures conversations, triggers PRM | FastAPI | — |
| **Metrics Server** | Aggregates training data for the dashboard | FastAPI | — |

### GPU Allocation

| Setup | Actor | Rollout | PRM | Tensor Parallelism |
|-------|-------|---------|-----|-------------------|
| **4x H100** | 2 GPUs | 1 GPU | 1 GPU | TP=2 |
| **3x H100** | 1 GPU | 1 GPU | 1 GPU | TP=1 |

## Quick Start

### 1. Create a RunPod Pod

| Setting | Value |
|---------|-------|
| GPU | 3-4x NVIDIA H100 80GB |
| Container Image | `slimerl/slime:latest` |
| Container Disk | 50 GB |
| Network Volume | 100 GB (mount at `/workspace`) |
| Start Command | `bash -c "sleep infinity"` |
| HTTP Ports | `30000, 8080, 8265` |

> **Critical**: Use `slimerl/slime:latest` as the container image. It has all dependencies pre-installed (Python 3.12, CUDA 12.9, PyTorch 2.9, SGLang, Ray, Megatron-LM). **Do NOT `pip install` anything** — it will break compiled CUDA extensions.

> **Critical**: Set `bash -c "sleep infinity"` as the Start Command or the container will crash on startup.

### 2. SSH into Your Pod

```bash
ssh root@<POD_IP> -p <PORT> -i ~/.ssh/id_ed25519
```

### 3. Run Setup

```bash
# Download and run the setup script
curl -sO https://raw.githubusercontent.com/VizuaraAILabs/openclaw-rl-tutorial/main/scripts/setup.sh
bash setup.sh
```

This clones the [OpenClaw-RL](https://github.com/Gen-Verse/OpenClaw-RL) repo, downloads the Qwen3-4B model (~8 GB), and generates launch scripts.

### 4. Deploy the Stack

```bash
# Copy deploy.sh to the pod
curl -sO https://raw.githubusercontent.com/VizuaraAILabs/openclaw-rl-tutorial/main/deploy.sh

# Set your API key (pick anything)
export SGLANG_API_KEY="pick-any-secret-key"

# Launch the training server (takes 3-5 min)
bash deploy.sh launch
```

Wait for: `[OpenClaw] your model is fired up and ready to roll`

### 5. Verify It Works

```bash
bash deploy.sh test
```

All 4 checks should pass (health, models, chat completion, GPU).

### 6. Start Chatting

```bash
# Interactive multi-turn chat
bash deploy.sh chat

# Or use curl directly
curl http://localhost:30000/v1/chat/completions \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $SGLANG_API_KEY" \
  -d '{"model":"qwen3-4b","messages":[{"role":"user","content":"Hello!"}],"max_tokens":512}'
```

### 7. Run Before/After Benchmarks

```bash
# Save pre-training baseline
bash deploy.sh benchmark

# ... have 30-50 conversations to fill training batches ...

# Save post-training results
bash deploy.sh benchmark
```

### 8. Shut Down

```bash
bash deploy.sh stop
```

Then stop or terminate the pod in the RunPod console. Network volume persists — your checkpoints are saved.

## Running on a Single Consumer GPU (RTX 5080, etc.)

The pipeline above needs 3-4x H100 80GB because it runs three concurrent full
copies of Qwen3-4B (Actor training via Megatron-LM, Rollout serving, PRM
judging) across separate GPUs, orchestrated by Ray. That doesn't fit on a
single 16GB consumer card. `local/` is a from-scratch alternative that
implements the *same idea* — chat → PRM scores it → GRPO trains on it →
model improves — as a sequential pipeline on one GPU, for setups like an
RTX 5080 (16GB) + Ryzen 9 9950X.

### What's different

| | H100 pipeline | Single-GPU (`local/`) |
|---|---|---|
| Training | Full-parameter, Megatron-LM, CPU-offloaded Adam | QLoRA (4-bit base + LoRA adapter), plain PyTorch |
| Serving | SGLang, dedicated GPU, always-on | Plain `transformers.generate()`, same GPU as training |
| PRM judge | Separate SGLang instance, dedicated GPU | Same model, self-evaluation prompt (no second full copy fits in 16GB) |
| Concurrency | Actor/Rollout/PRM run simultaneously on separate GPUs | Serialized on one GPU — a background thread pauses briefly to run a GRPO step every `LOCAL_BATCH_SIZE` scored turns |
| Orchestration | Ray + Slime async | A single Python process (`local/server.py`) + one background trainer thread |

The GRPO math itself (PPO-style clipped surrogate, low-variance KL penalty
against the frozen base weights, raw PRM score as the advantage since group
size is 1) is reimplemented directly in [`local/model_manager.py`](local/model_manager.py)
to match this repo's [Training Details](#training-details) hyperparameters —
it isn't a different algorithm, just a different execution engine.

Everything else — the PRM judge prompts, the `\boxed{}` score parsing, the
explicit-sentiment regex override, the dashboard, `scripts/chat.py`,
`scripts/benchmark.py`, `pod-server/metrics_server.py`, and the
WhatsApp/OpenClaw integration — is reused as-is; they only ever talk to an
OpenAI-compatible HTTP endpoint, which `local/server.py` also serves on
`localhost:30000`.

### Setup

```bash
bash scripts/setup_local.sh          # creates a venv, installs deps, downloads Qwen3-4B-Thinking-2507
export SGLANG_API_KEY="pick-any-secret-key"
bash scripts/run_local.sh launch     # loads the model + starts the local server and metrics server
bash scripts/run_local.sh test       # same 4 checks as the pod path
bash scripts/run_local.sh chat       # interactive chat — reuses scripts/chat.py unchanged
bash scripts/run_local.sh benchmark before   # reuses scripts/benchmark.py unchanged
bash scripts/run_local.sh monitor    # tail server + training logs
bash scripts/run_local.sh stop
```

Point the dashboard's `.env.local` at `http://localhost:30000/v1` and
`http://localhost:8080` instead of a RunPod URL — everything else about the
dashboard is unchanged.

### Tuning for 16GB

Defaults in `scripts/run_local.sh` are already turned down from the H100
values (32K context / 8K max response / batch 32) to fit 16GB:

| Env var | Default | H100 equivalent |
|---|---|---|
| `MAX_SEQ_LENGTH` | 8192 | 32768 |
| `MAX_RESPONSE_LENGTH` | 1536 | 8192 |
| `LOCAL_BATCH_SIZE` (turns per GRPO step) | 8 | 32 |
| `PRM_M` (judge votes) | 3 | 3 |

If you hit OOM, lower `MAX_SEQ_LENGTH`/`MAX_RESPONSE_LENGTH` first, then
`LORA_RANK` (default 16).

### Honest caveats

- **Untested on real hardware.** This was written and reviewed without an
  RTX 5080 available to run it on — the code compiles and the logic mirrors
  the pod pipeline's math, but expect to debug memory/dtype issues on your
  actual machine before the first successful training step.
- **Throughput is much lower.** No continuous batching, no paged attention,
  one GPU doing everything sequentially. Expect a meaningful checkpoint
  update after tens of conversations over an hour or more, not the H100
  path's "30-50 conversations in 3-4 hours."
- **The PRM judge is a self-evaluation**, not an independent model copy —
  it uses the same (currently-adapted) weights with a judging prompt. This
  is a reasonable approximation for personal use but is a weaker signal
  than a truly independent judge.
- A chat request that arrives while a GRPO step is running will simply wait
  for the lock rather than getting a `503` — the training step is short
  (one small batch), so this shows up as an occasional latency spike, not a
  broken request.

## Dashboard

A real-time Next.js dashboard that shows training metrics, GPU stats, and conversation history.

<p align="center">
  <img src="assets/dashboard.png" alt="Dashboard" width="800"/>
</p>

### Setup

```bash
# On your local machine
cd dashboard
cp .env.example .env.local
```

Edit `.env.local` with your pod's URLs:

```env
RUNPOD_BASE_URL=https://<YOUR-POD-ID>-8080.proxy.runpod.net
SGLANG_BASE_URL=https://<YOUR-POD-ID>-30000.proxy.runpod.net/v1
SGLANG_API_KEY=pick-any-secret-key
MODEL_NAME=qwen3-4b
```

Start the metrics server on the pod:

```bash
# On the pod (in a second terminal)
cd /workspace/OpenClaw-RL
pip install -q fastapi uvicorn
uvicorn pod-server.metrics_server:app --host 0.0.0.0 --port 8080
```

Run the dashboard:

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Features

- **Live training metrics** — sample count, batch progress, training steps, average score
- **Score chart** — real-time PRM score visualization (last 50 samples)
- **GPU monitor** — utilization, memory, temperature for all GPUs
- **Conversation feed** — live stream of chat exchanges with PRM scores
- **Chat panel** — chat with the model directly from the dashboard
- **Demo mode** — works without a pod connection (generates synthetic data)

## WhatsApp Integration (Optional)

Connect a WhatsApp number so your everyday conversations train the model. This uses [OpenClaw](https://github.com/nicholasgriffintn/openclaw), an open-source WhatsApp AI gateway.

### 1. Install Node.js 22 and OpenClaw

```bash
# Install Node.js 22 (via fnm, nvm, or direct download)
curl -fsSL https://fnm.vercel.app/install | bash
fnm install 22
fnm use 22

# Install OpenClaw CLI
npm install -g openclaw
```

### 2. Set Up the Gateway

```bash
openclaw onboard
```

Follow the prompts to create your gateway configuration.

### 3. Configure the SGLang Provider

Edit your OpenClaw config (usually `~/.openclaw/openclaw.json`) to point to your RunPod pod:

```json
{
  "providers": [
    {
      "name": "sglang",
      "type": "openai",
      "baseUrl": "https://<YOUR-POD-ID>-30000.proxy.runpod.net/v1",
      "apiKey": "pick-any-secret-key",
      "models": [
        {
          "name": "qwen3-4b",
          "maxTokens": 4096,
          "temperature": 0.6
        }
      ]
    }
  ],
  "defaultModel": "sglang:qwen3-4b"
}
```

See [`openclaw-config-example.json`](openclaw-config-example.json) for a complete example.

### 4. Link WhatsApp

```bash
openclaw pair
```

Scan the QR code with WhatsApp on your phone (Linked Devices → Link a Device).

### 5. Start the Gateway

```bash
source scripts/openclaw-env.sh
openclaw start
```

Messages you send/receive on WhatsApp will now flow through the model and contribute to training.

### Critical: Updating After Pod Restart

When your RunPod pod restarts, it gets a new pod ID. You must update the pod URL in **three places**:

1. **OpenClaw config**: `~/.openclaw/openclaw.json` → update `baseUrl`
2. **Agent model cache**: `~/.openclaw/agents/main/agent/models.json` → update `baseUrl`
3. **Dashboard env**: `dashboard/.env.local` → update `RUNPOD_BASE_URL` and `SGLANG_BASE_URL`

> Missing the `models.json` update is the most common cause of "404 status code (no body)" errors. The agent reads from this cached file, not from `openclaw.json`.

## Training Details

| Parameter | Value |
|-----------|-------|
| Base Model | [Qwen3-4B-Thinking-2507](https://huggingface.co/Qwen/Qwen3-4B-Thinking-2507) |
| RL Algorithm | GRPO (Group Relative Policy Optimization) |
| Learning Rate | 1e-6 (constant) |
| KL Penalty | 0.02 (low-variance KL) |
| Clip Range | 0.2 / 0.28 |
| Batch Size | 32 samples per training step |
| Max Response Length | 8,192 tokens |
| Context Length | 32,768 tokens |
| PRM Evaluations | 3 independent votes per response |
| Optimizer | Adam (CPU-offloaded, precision-aware) |

## How PRM Scoring Works

The Process Reward Model (PRM) is another copy of the same Qwen3-4B model running on a dedicated GPU. For each assistant response:

1. The PRM receives the full conversation context
2. It generates **3 independent evaluations** (M=3)
3. Each evaluation votes **-1** (poor), **0** (neutral), or **1** (good)
4. The majority vote becomes the final score
5. Scores are normalized to 0.0–1.0 for the dashboard (`(raw + 1) / 2`)
6. This score becomes the reward signal for GRPO training

The PRM can judge in two ways:
- **Multi-turn**: reads the user's follow-up message to infer if the response was helpful
- **Single-turn**: evaluates the response quality directly when there's no follow-up

Additionally, explicit user sentiment (e.g., "thanks!", "that's wrong") overrides the LLM-based PRM via regex pattern matching.

## Cost Estimate

| Phase | Time | Cost (4x H100 @ ~$10/hr) |
|-------|------|--------------------------|
| Setup + model download | 15 min | ~$2.50 |
| Server startup | 5 min | ~$0.80 |
| Fill first training batch (32 samples) | 30-60 min | ~$5-10 |
| Extended training (50+ conversations) | 2-3 hrs | ~$20-30 |
| **Total for a full session** | **3-4 hrs** | **~$30-45** |

> Tip: Use RunPod's **Stop** (not Terminate) to keep your network volume. You'll only pay for storage ($0.10/GB/month) between sessions. Your model checkpoints and training data persist.

## File Structure

```
openclaw-rl-tutorial/
├── deploy.sh                           # One-script deployment orchestrator
├── openclaw-config-example.json        # Example OpenClaw provider config
├── LICENSE
├── README.md
│
├── pod-server/
│   ├── openclaw_api_server.py          # API proxy + PRM scoring + training submission
│   └── metrics_server.py              # Metrics aggregator for dashboard (reused by local/ too)
│
├── local/                              # Single-GPU alternative (RTX 5080, etc.) — see above
│   ├── model_manager.py                # QLoRA model: generation + GRPO train_step
│   ├── server.py                       # FastAPI server: PRM scoring + buffering + trainer thread
│   └── requirements.txt
│
├── scripts/
│   ├── setup.sh                        # One-command pod setup
│   ├── run_4gpu.sh                     # Launch script (4x H100, TP=2)
│   ├── run_3gpu.sh                     # Launch script (3x H100, TP=1)
│   ├── setup_local.sh                  # One-command single-GPU setup
│   ├── run_local.sh                    # launch/test/chat/benchmark/monitor/stop for single-GPU
│   ├── chat.py                         # Interactive multi-turn chat client (pod + local)
│   ├── benchmark.py                    # Before/after comparison tool (pod + local)
│   └── openclaw-env.sh                 # Shell env setup for WhatsApp integration
│
├── dashboard/                          # Next.js real-time dashboard
│   ├── src/
│   │   ├── app/                        # Pages + API routes
│   │   ├── components/                 # UI components (training, chat, layout)
│   │   ├── hooks/                      # Polling hooks (metrics, gpu, conversations)
│   │   ├── stores/                     # Zustand state management
│   │   └── lib/                        # Types, constants, demo data
│   ├── package.json
│   └── .env.example                    # Template for .env.local
│
└── assets/
    └── dashboard.png                   # Dashboard screenshot
```

## deploy.sh Commands

| Command | What It Does |
|---------|-------------|
| `bash deploy.sh setup` | Clone repo + download Qwen3-4B model (~8 GB) |
| `bash deploy.sh launch` | Start the RL training server (3-5 min) |
| `bash deploy.sh test` | Run 4-step verification |
| `bash deploy.sh chat` | Interactive multi-turn chat |
| `bash deploy.sh benchmark` | Run 10 test prompts (before/after comparison) |
| `bash deploy.sh monitor` | Watch training logs in real-time |
| `bash deploy.sh stop` | Shut down server + Ray cluster |

## Troubleshooting

| Problem | Solution |
|---------|----------|
| Container crashes on start | Set Start Command to `bash -c "sleep infinity"` |
| `ModuleNotFoundError` | You're using the wrong Docker image. Must be `slimerl/slime:latest` |
| Server not responding on port 30000 | Wait 3-5 min for startup. Check with `curl localhost:30000/healthz` |
| `train_async.py not found` | You must `cd /workspace/OpenClaw-RL/slime` before launching |
| Path errors about `/absolute/path/to/` | The upstream launch script has placeholder paths — use our pre-configured scripts |
| SCP not working with RunPod SSH | RunPod uses an SSH relay. Use `curl` or heredocs to transfer files |
| WhatsApp "404 status code (no body)" | Update `baseUrl` in **both** `openclaw.json` AND `agents/main/agent/models.json` |
| PRM scores all 0.5 | Model may need warmup. Have a few more conversations with clear good/bad signals |
| Dashboard shows "Demo Mode" | Check `.env.local` URLs match your current pod ID. Restart with `npm run dev` |
| Training not starting | Need 32 samples to fill a batch. Check count with `wc -l` on the PRM record file |
| GPU out of memory | Reduce `--rollout-max-context-len` or use 4 GPUs instead of 3 |

## Credits

- [OpenClaw-RL](https://github.com/Gen-Verse/OpenClaw-RL) by Gen-Verse — the GRPO training framework
- [Slime](https://github.com/THUDM/Slime) by THUDM (Tsinghua University) — async RL orchestration
- [SGLang](https://github.com/sgl-project/sglang) — fast LLM serving
- [Megatron-LM](https://github.com/NVIDIA/Megatron-LM) by NVIDIA — distributed training
- [OpenClaw](https://github.com/nicholasgriffintn/openclaw) — WhatsApp AI gateway
- Built by [Vizuara AI Labs](https://vizuara.ai)

## License

Scripts and dashboard code in this repo are MIT licensed. OpenClaw-RL, Slime, SGLang, and Megatron-LM have their own licenses — see their respective repositories.
