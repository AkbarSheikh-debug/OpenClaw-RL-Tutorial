import json, os, re, subprocess
from pathlib import Path
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

def strip_thinking(text):
    """Strip reasoning traces from model output.
    The model outputs: thinking...\n</think>\n\nactual answer
    The opening <think> tag is part of the prompt template, not the response.
    """
    if "</think>" in text:
        return text.split("</think>", 1)[1].strip()
    # Also handle full <think>...</think> tags
    return re.sub(r"<think>.*?</think>\s*", "", text, flags=re.DOTALL).strip()

def normalize_score(raw):
    """Convert PRM score from {-1, 0, 1} to {0.0, 0.5, 1.0} for dashboard display."""
    if raw is None: return None
    return round((raw + 1) / 2, 2)

app = FastAPI()
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

LOG_PATH = os.environ.get("OPENCLAW_LOG_PATH", "/workspace/OpenClaw-RL/openclaw-rl/results/qwen3_4b_record.jsonl")
PRM_PATH = os.environ.get("OPENCLAW_PRM_PATH", "/workspace/OpenClaw-RL/openclaw-rl/results/qwen3_4b_record_prm.jsonl")
BATCH_SIZE = int(os.environ.get("OPENCLAW_BATCH_SIZE", "32"))

def read_jsonl(path):
    p = Path(path)
    if not p.exists(): return []
    entries = []
    for line in open(p):
        if not line.strip(): continue
        try: entries.append(json.loads(line))
        except: continue
    return entries

def get_prompt_map(records):
    m = {}
    for e in records:
        sid = e.get("session_id", "")
        turn = e.get("turn", 0)
        prompt = ""
        msgs = e.get("messages", [])
        # Get the last user message (the one for this specific turn)
        for msg in reversed(msgs):
            if msg.get("role") == "user":
                raw = msg.get("content", "")
                if isinstance(raw, list):
                    parts = [p.get("text", "") for p in raw if isinstance(p, dict) and p.get("type") == "text"]
                    raw = " ".join(parts)
                prompt = raw if isinstance(raw, str) else str(raw)
                break
        # Strip any chat template tokens
        prompt = prompt.replace("<|im_start|>", "").replace("<|im_end|>", "").strip()
        if prompt.startswith("user\n"):
            prompt = prompt[5:]
        if sid:
            m[(sid, turn)] = prompt[:50]
    return m

@app.get("/metrics")
def get_metrics():
    records = read_jsonl(LOG_PATH)
    prm_entries = read_jsonl(PRM_PATH)
    prompt_map = get_prompt_map(records)
    total = len(prm_entries)
    scores = [normalize_score(e.get("score", 0)) for e in prm_entries]
    avg = round(sum(scores)/len(scores), 4) if scores else 0
    chart = [{"index": i+1, "score": s} for i, s in enumerate(scores[-50:])]
    recent = prm_entries[-15:]
    rscores = []
    for i, e in enumerate(recent):
        sid = e.get("session_id", "")
        turn = e.get("turn", 0)
        preview = prompt_map.get((sid, turn), sid[:8])
        rscores.append({"index": total-len(recent)+i+1, "score": normalize_score(e.get("score", 0)), "promptPreview": preview, "timestamp": e.get("timestamp", "")})
    return {"totalSamples": total, "batchProgress": total % BATCH_SIZE, "batchSize": BATCH_SIZE, "trainingSteps": total // BATCH_SIZE, "averageScore": avg, "recentScores": rscores, "chartScores": chart}

@app.get("/prm-debug")
def prm_debug():
    """Raw PRM records for debugging — shows votes and representative evals."""
    prm_entries = read_jsonl(PRM_PATH)
    records = read_jsonl(LOG_PATH)
    prompt_map = get_prompt_map(records)
    out = []
    for e in prm_entries[-10:]:
        sid = e.get("session_id", "")
        turn = e.get("turn", 0)
        preview = prompt_map.get((sid, turn), sid[:8])
        out.append({
            "session_id": sid,
            "turn": turn,
            "raw_score": e.get("score"),
            "votes": e.get("votes"),
            "representative_eval": e.get("representative_eval", "")[:500],
            "promptPreview": preview,
        })
    return {"entries": out}

@app.get("/gpu")
def get_gpu():
    try:
        r = subprocess.run(["nvidia-smi", "--query-gpu=index,name,utilization.gpu,memory.used,memory.total,temperature.gpu", "--format=csv,noheader,nounits"], capture_output=True, text=True, timeout=5)
        gpus = []
        for line in r.stdout.strip().split("\n"):
            if not line.strip(): continue
            p = [x.strip() for x in line.split(",")]
            if len(p) >= 6:
                gpus.append({"index": int(p[0]), "name": p[1], "utilization": int(p[2]), "memoryUsed": round(int(p[3])/1024,1), "memoryTotal": round(int(p[4])/1024,1), "temperature": int(p[5])})
        return {"gpus": gpus}
    except Exception as e:
        return {"gpus": [], "error": str(e)}

@app.get("/conversations")
def get_conversations():
    records = read_jsonl(LOG_PATH)
    prm_entries = read_jsonl(PRM_PATH)
    prm_map = {}
    for e in prm_entries:
        key = (e.get("session_id", ""), e.get("turn", 0))
        prm_map[key] = e.get("score", 0)
    convos = []
    for rec in records[-30:]:
        sid = rec.get("session_id", "")
        turn = rec.get("turn", 0)
        msgs = rec.get("messages", [])
        user_msg = ""
        for msg in reversed(msgs):
            if msg.get("role") == "user":
                raw = msg.get("content", "")
                if isinstance(raw, list):
                    parts = [p.get("text", "") for p in raw if isinstance(p, dict) and p.get("type") == "text"]
                    raw = " ".join(parts)
                user_msg = raw
                break
        user_msg = user_msg.replace("<|im_start|>", "").replace("<|im_end|>", "").strip()
        if user_msg.startswith("user\n"):
            user_msg = user_msg[5:]
        # Skip media attachments (voice notes, images)
        if user_msg.startswith("[media attached:"):
            continue
        response = rec.get("response_text", "")
        response = strip_thinking(response)
        response = response.replace("<|im_end|>", "").replace("<|im_start|>", "").strip()
        score = normalize_score(prm_map.get((sid, turn)))
        source = "whatsapp" if sid.startswith("openclaw-") else "dashboard"
        convos.append({
            "session_id": sid,
            "turn": turn,
            "timestamp": rec.get("timestamp", ""),
            "user_message": user_msg[:500],
            "assistant_response": response[:3000],
            "score": score,
            "source": source,
        })
    return {"conversations": convos}

@app.get("/health")
def health():
    return {"status": "ok"}
