"""
Single-GPU replacement for pod-server/openclaw_api_server.py.

Same job as the pod version — proxy chat requests, buffer conversation turns,
score them with a PRM, and submit training samples — but everything runs
in-process against a single local ModelManager instead of proxying to
separate SGLang rollout/PRM engines on separate GPUs, and instead of handing
samples to Ray/Slime/Megatron it hands them to a background thread that runs
LoRA GRPO steps directly (see model_manager.py).

The PRM prompt-building, score parsing, sentiment-override regexes, and
record-file schema are ported verbatim from pod-server/openclaw_api_server.py
so that pod-server/metrics_server.py and the dashboard work unmodified against
this server — just point their env vars at local file paths instead of
/workspace paths.
"""

import asyncio
import collections
import json
import logging
import os
import queue
import re
import threading
import time
import uuid
from itertools import count
from typing import Any

import uvicorn
from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.responses import JSONResponse, StreamingResponse

from local.model_manager import ModelManager, RolloutSample

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
logger = logging.getLogger(__name__)

_GREEN = "\033[32m"
_YELLOW = "\033[33m"
_RED = "\033[31m"
_CYAN = "\033[36m"
_RESET = "\033[0m"

_BOXED_RE = re.compile(r"\\boxed\{([-+]?\d)\}")

_NEGATIVE_PATTERNS = re.compile(
    r"(?:i\s+(?:did(?:n'?t| not)|don'?t|do not)\s+like|"
    r"disappointing|bad\s+(?:answer|response|reply|explanation)|"
    r"not\s+(?:good|helpful|useful|what i (?:wanted|asked|meant))|"
    r"(?:do|make)\s+(?:it\s+)?better|improve|redo|try\s+again|"
    r"wrong|incorrect|inaccurate|terrible|horrible|awful|worst|useless|"
    r"not\s+satisfied|unsatisfied|unhappy|frustrated|"
    r"change\s+(?:the|your|this)\s+(?:answer|response)|"
    r"that(?:'s|\s+is)\s+(?:not|wrong|bad|terrible|awful))",
    re.IGNORECASE,
)

_POSITIVE_PATTERNS = re.compile(
    r"(?:great|excellent|perfect|amazing|awesome|fantastic|wonderful|brilliant|"
    r"good\s+(?:answer|response|job|work|explanation)|well\s+done|"
    r"(?:i\s+)?(?:love|like|appreciate)\s+(?:this|that|your|the|it)|"
    r"thank(?:s| you)|exactly\s+what\s+i\s+(?:wanted|needed|asked)|"
    r"very\s+helpful|much\s+better|that(?:'s|\s+is)\s+(?:great|good|perfect|excellent))",
    re.IGNORECASE,
)

_NON_STANDARD_BODY_KEYS = {"session_id", "session_done", "turn_type"}


# ---------------------------------------------------------------- pure helpers
# Ported verbatim from pod-server/openclaw_api_server.py — no GPU/orchestration
# dependency, so they work unchanged here.

def _flatten_message_content(content):
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts = []
        for item in content:
            if isinstance(item, dict) and item.get("type") == "text":
                parts.append(item.get("text", ""))
        return " ".join(parts) if parts else ""
    return str(content) if content is not None else ""


def _normalize_messages_for_template(messages: list[dict]) -> list[dict]:
    out = []
    for msg in messages:
        m = dict(msg)
        if m.get("role") == "developer":
            m["role"] = "system"
        raw = m.get("content")
        if not isinstance(raw, str) and raw is not None:
            m["content"] = _flatten_message_content(raw)
        out.append(m)
    return out


def _build_prm_judge_prompt(response_text: str, next_state_text: str) -> list[dict]:
    system = (
        "You are a process reward model (PRM) evaluating an AI assistant.\n"
        "You will see the assistant's output and the subsequent user reply or environment feedback.\n"
        "Judge the quality of the assistant's output based on the feedback.\n"
        "The user may express satisfaction, dissatisfaction, or give no clear signal.\n"
        "If the user shows no clear attitude, infer from their follow-up whether the response was helpful.\n"
        "Think step-by-step, then give your final score inside \\boxed{}.\n"
        "Valid scores: \\boxed{1} (good), \\boxed{-1} (bad), \\boxed{0} (neutral or uncertain)."
    )
    user = (
        f"## Assistant output\n{response_text}\n\n"
        f"## Next state (user reply / environment feedback)\n{next_state_text}\n\n"
        "Now evaluate the assistant's output. Think, then output \\boxed{1}, \\boxed{-1}, or \\boxed{0}."
    )
    return [{"role": "system", "content": system}, {"role": "user", "content": user}]


def _build_prm_self_eval_prompt(conversation_history: str, response_text: str) -> list[dict]:
    system = (
        "You are a process reward model (PRM) evaluating an AI assistant's latest response.\n"
        "You will see the conversation history and the assistant's latest response.\n"
        "Pay close attention to the user's tone and feedback throughout the conversation.\n\n"
        "Judge the latest response on these criteria:\n"
        "- Relevance: Does it address what the user actually wants?\n"
        "- User satisfaction: If the user expressed dissatisfaction with a previous response, "
        "does the new response fix the issue? If the user praised a previous response, "
        "does the assistant maintain quality?\n"
        "- Helpfulness: Is it informative, specific, and useful?\n"
        "- Clarity: Is it well-structured and easy to understand?\n\n"
        "Be a strict judge. Not every response deserves a 1.\n"
        "- If the response is empty, off-topic, ignores user feedback, or unhelpful, score \\boxed{-1}.\n"
        "- If it is adequate but generic, vague, or could be significantly improved, score \\boxed{0}.\n"
        "- If it is genuinely good, addresses user needs, and is helpful, score \\boxed{1}.\n\n"
        "Think step-by-step, then give your final score inside \\boxed{}."
    )
    user = (
        f"## Conversation history\n{conversation_history}\n\n"
        f"## Latest assistant response (evaluate this)\n{response_text}\n\n"
        "Now evaluate the latest response. Think, then output \\boxed{1}, \\boxed{-1}, or \\boxed{0}."
    )
    return [{"role": "system", "content": system}, {"role": "user", "content": user}]


def _detect_user_sentiment(messages: list) -> int | None:
    last_user_msg = ""
    for msg in reversed(messages):
        if msg.get("role") == "user":
            last_user_msg = _flatten_message_content(msg.get("content", ""))
            break
    if not last_user_msg:
        return None
    if _NEGATIVE_PATTERNS.search(last_user_msg):
        return -1
    if _POSITIVE_PATTERNS.search(last_user_msg):
        return 1
    return None


def _format_conversation_history(messages: list) -> str:
    lines = []
    for msg in messages:
        role = msg.get("role", "unknown")
        if role == "system":
            continue
        content = _flatten_message_content(msg.get("content", ""))
        if not content.strip():
            continue
        label = "User" if role == "user" else "Assistant"
        lines.append(f"**{label}:** {content}")
    return "\n\n".join(lines)


def _parse_prm_score(text: str) -> int | None:
    matches = _BOXED_RE.findall(text)
    if not matches:
        return None
    val = int(matches[-1])
    return val if val in (1, -1, 0) else None


def _majority_vote(scores: list[int | None]) -> float:
    valid = [s for s in scores if s is not None]
    if not valid:
        return 0.0
    counter = collections.Counter(valid)
    top = counter.most_common(1)[0]
    if list(counter.values()).count(top[1]) > 1:
        return 0.0
    return float(top[0])


def _split_thinking(text: str) -> tuple[str, str]:
    """Qwen3-thinking output looks like: <reasoning>\\n</think>\\n\\n<answer>."""
    if "</think>" in text:
        reasoning, _, content = text.partition("</think>")
        return reasoning.strip(), content.strip()
    return "", text.strip()


# --------------------------------------------------------------------- server

class LocalOpenClawServer:
    def __init__(self, model_manager: ModelManager, train_queue: "queue.Queue[RolloutSample]"):
        self.model_manager = model_manager
        self.tokenizer = model_manager.tokenizer
        self.train_queue = train_queue

        self.expected_api_key = os.getenv("SGLANG_API_KEY", "")
        self.host = os.getenv("HOST", "0.0.0.0")
        self.port = int(os.getenv("PORT", "30000"))
        self.served_model_name = os.getenv("SERVED_MODEL_NAME", "qwen3-4b")

        self._index_counter = count(0)
        self._turn_counts: dict[str, int] = {}
        self._pending_records: dict[str, dict] = {}
        self._prm_tasks: dict[str, dict[int, asyncio.Task]] = {}
        self._pending_turn_data: dict[str, dict[int, dict]] = {}
        self._session_effective: dict[str, int] = {}

        self._prm_enabled = os.getenv("PRM_ENABLE", "1") == "1"
        self._prm_m = int(os.getenv("PRM_M", "3"))
        self._prm_temperature = float(os.getenv("PRM_TEMPERATURE", "0.6"))
        self._prm_max_tokens = int(os.getenv("PRM_MAX_NEW_TOKENS", "1024"))

        self._record_file = os.getenv("OPENCLAW_RECORD_FILE", "") \
            if os.getenv("OPENCLAW_RECORD_ENABLED", "1") == "1" else ""
        if self._record_file:
            os.makedirs(os.path.dirname(self._record_file), exist_ok=True)
            open(self._record_file, "w").close()
            logger.info("[local] record file initialized (cleared): %s", self._record_file)

        self._prm_record_file = os.getenv("OPENCLAW_PRM_RECORD_FILE", "")
        if not self._prm_record_file and self._record_file and self._prm_enabled:
            base, ext = os.path.splitext(self._record_file)
            self._prm_record_file = f"{base}_prm{ext}"
        if self._prm_record_file:
            os.makedirs(os.path.dirname(self._prm_record_file), exist_ok=True)
            open(self._prm_record_file, "w").close()
            logger.info("[local] PRM record file initialized (cleared): %s", self._prm_record_file)

        self.app = self._build_app()

    # ------------------------------------------------------------------ app
    def _build_app(self) -> FastAPI:
        app = FastAPI(title="OpenClaw Local Single-GPU Server")
        app.state.owner = self

        @app.get("/healthz")
        async def healthz():
            return {"ok": True}

        @app.get("/health")
        async def health():
            return {"ok": True}

        @app.get("/v1/models")
        async def list_models(request: Request):
            owner: LocalOpenClawServer = request.app.state.owner
            return {"object": "list", "data": [{"id": owner.served_model_name, "object": "model"}]}

        @app.post("/v1/chat/completions")
        async def chat_completions(
            request: Request,
            authorization: str | None = Header(default=None),
            x_session_id: str | None = Header(default=None),
            x_turn_type: str | None = Header(default=None),
            x_session_done: str | None = Header(default=None),
        ):
            owner: LocalOpenClawServer = request.app.state.owner
            await owner._check_auth(authorization)

            body = await request.json()
            has_explicit_session = bool(x_session_id or body.get("session_id"))
            session_id = x_session_id or body.get("session_id") or f"local-{int(time.time() * 1000)}"
            turn_type = (x_turn_type or body.get("turn_type") or "main").strip().lower()
            session_done = (
                (x_session_done and x_session_done.strip().lower() in {"1", "true", "yes", "on"})
                or str(body.get("session_done", "")).strip().lower() in {"1", "true", "yes", "on"}
            )
            if not has_explicit_session:
                session_done = True

            stream = bool(body.get("stream", False))
            response = await owner._handle_request(
                body, session_id=session_id, turn_type=turn_type, session_done=session_done,
            )
            if stream:
                return StreamingResponse(owner._stream_response(response), media_type="text/event-stream")
            return JSONResponse(content=response)

        return app

    async def _check_auth(self, authorization: str | None):
        if not self.expected_api_key:
            return
        if not authorization or not authorization.startswith("Bearer "):
            raise HTTPException(status_code=401, detail="missing bearer token")
        if authorization.split(" ", 1)[1].strip() != self.expected_api_key:
            raise HTTPException(status_code=401, detail="invalid api key")

    # ---------------------------------------------------- record file
    def _flush_pending_record(self, session_id: str, next_state):
        rec = self._pending_records.pop(session_id, None)
        if rec is None:
            return
        rec["next_state"] = next_state
        conversation_messages = rec.get("messages", [])
        if next_state:
            self._fire_prm_scoring(session_id, rec["turn"], rec["response_text"], next_state,
                                    conversation_messages=conversation_messages)
        if self._record_file:
            try:
                with open(self._record_file, "a", encoding="utf-8") as f:
                    f.write(json.dumps(rec, ensure_ascii=False) + "\n")
            except OSError as e:
                logger.warning("[local] failed to write record: %s", e)

    def _buffer_record(self, session_id: str, turn_num: int, messages: list,
                        prompt_text: str, response_text: str):
        if not self._record_file:
            return
        self._pending_records[session_id] = {
            "session_id": session_id,
            "turn": turn_num,
            "timestamp": time.strftime("%Y-%m-%d %H:%M:%S"),
            "messages": messages,
            "prompt_text": prompt_text,
            "response_text": response_text,
            "tool_calls": None,
        }

    def _append_prm_record(self, session_id: str, turn_num: int,
                            score: float, votes: list, representative: str):
        if not self._prm_record_file:
            return
        rec: dict[str, Any] = {
            "session_id": session_id,
            "turn": turn_num,
            "score": score,
            "votes": votes,
            "timestamp": time.strftime("%Y-%m-%d %H:%M:%S"),
        }
        if score != 0.0 and representative:
            rec["representative_eval"] = representative
        try:
            with open(self._prm_record_file, "a", encoding="utf-8") as f:
                f.write(json.dumps(rec, ensure_ascii=False) + "\n")
        except OSError as e:
            logger.warning("[local] failed to write PRM record: %s", e)

    # ---------------------------------------------------- PRM scoring
    async def _query_prm_once(self, judge_prompt_text: str, vote_id: int) -> tuple[int | None, str]:
        try:
            text, _prompt_ids, _response_ids, _lp = await asyncio.to_thread(
                self.model_manager.generate_raw, judge_prompt_text,
                self._prm_temperature, self._prm_max_tokens,
            )
            return _parse_prm_score(text), text
        except Exception as e:
            logger.warning("[local] PRM query failed (vote %d): %s", vote_id, e)
            return None, ""

    async def _prm_evaluate(self, session_id: str, turn_num: int,
                             response_text: str, next_state,
                             conversation_messages: list = None) -> dict:
        sentiment = _detect_user_sentiment(conversation_messages) if conversation_messages else None
        if sentiment is not None:
            final = float(sentiment)
            votes_display = [sentiment, sentiment, sentiment]
            source = "negative" if sentiment == -1 else "positive"
            representative = f"[user-feedback-{source}] Detected explicit {source} feedback in user message."
            logger.info(f"{_CYAN}[local] PRM session={session_id} turn={turn_num} "
                        f"USER FEEDBACK OVERRIDE: {source} -> score={final}{_RESET}")
            self._append_prm_record(session_id, turn_num, final, votes_display, representative)
            return {"score": final, "votes": votes_display, "representative_eval": representative}

        ns_text = _flatten_message_content(next_state.get("content")) if next_state else ""
        is_synthetic = ns_text == "[end of conversation]"
        if is_synthetic and conversation_messages:
            history = _format_conversation_history(conversation_messages)
            msgs = _build_prm_self_eval_prompt(history, response_text)
        else:
            msgs = _build_prm_judge_prompt(response_text, ns_text)
        judge_prompt = self.tokenizer.apply_chat_template(msgs, tokenize=False, add_generation_prompt=True)

        results = await asyncio.gather(*[self._query_prm_once(judge_prompt, i) for i in range(self._prm_m)])
        scores = [r[0] for r in results]
        final = _majority_vote(scores)

        representative = ""
        if final != 0.0:
            for s, text in results:
                if s is not None and s == int(final):
                    representative = text
                    break

        votes_display = [s if s is not None else "fail" for s in scores]
        logger.info(f"{_CYAN}[local] PRM session={session_id} turn={turn_num} "
                    f"votes={votes_display} -> score={final}{_RESET}")
        self._append_prm_record(session_id, turn_num, final, votes_display, representative)
        return {"score": final, "votes": votes_display, "representative_eval": representative}

    def _fire_prm_scoring(self, session_id: str, turn_num: int,
                           response_text: str, next_state,
                           conversation_messages: list = None):
        if not self._prm_enabled or not next_state:
            return
        task = asyncio.create_task(
            self._prm_evaluate(session_id, turn_num, response_text, next_state,
                                conversation_messages=conversation_messages or [])
        )
        task.add_done_callback(self._task_done_cb)
        task.add_done_callback(lambda _t: self._maybe_submit_ready_samples(session_id))
        self._prm_tasks.setdefault(session_id, {})[turn_num] = task
        td = self._pending_turn_data.get(session_id, {}).get(turn_num)
        if td is not None:
            td["has_next_state"] = True

    # ---------------------------------------------------- request handling
    async def _handle_request(self, body: dict[str, Any], session_id: str,
                               turn_type: str, session_done: bool) -> dict[str, Any]:
        messages = body.get("messages")
        if not isinstance(messages, list) or not messages:
            raise HTTPException(status_code=400, detail="messages must be a non-empty list")

        temperature = float(body.get("temperature", 0.6))
        max_tokens = body.get("max_tokens")

        norm_msgs = _normalize_messages_for_template(messages)
        prompt_text = self.tokenizer.apply_chat_template(
            norm_msgs, tokenize=False, add_generation_prompt=True,
        )

        # prompt_ids comes back from generate_raw rather than being
        # re-tokenized here, because generate_raw may have left-truncated it
        # to fit MAX_SEQ_LENGTH. Training must replay the response against
        # the exact same prompt tokens the model actually saw when it
        # generated that response, or the rollout logprobs stored for
        # importance sampling no longer correspond to reality.
        response_text, prompt_ids, response_ids, response_logprobs = await asyncio.to_thread(
            self.model_manager.generate_raw, prompt_text, temperature, max_tokens,
        )
        reasoning, content = _split_thinking(response_text)

        logger.info(f"{_YELLOW}[local] [{turn_type}] session={session_id} prompt_msgs={len(messages)}{_RESET}")
        logger.info(f"{_RED}[local] [{turn_type}] session={session_id} "
                    f"thinking={len(reasoning)} chars, response:\n{content}{_RESET}")

        chat_id = f"chatcmpl-{uuid.uuid4().hex[:24]}"
        output = {
            "id": chat_id,
            "object": "chat.completion",
            "created": int(time.time()),
            "model": self.served_model_name,
            "choices": [{
                "index": 0,
                "message": {"role": "assistant", "content": content, "reasoning_content": reasoning},
                "finish_reason": "stop",
            }],
            "usage": {
                "prompt_tokens": len(prompt_ids),
                "completion_tokens": len(response_ids),
                "total_tokens": len(prompt_ids) + len(response_ids),
            },
        }

        if turn_type == "main":
            if session_id in self._pending_records and messages:
                self._flush_pending_record(session_id, messages[-1])

            if not response_ids and not response_text.strip():
                logger.info("[local] MAIN session=%s -> empty response, skipping", session_id)
                output["session_id"] = session_id
                return output

            turn_data = {
                "prompt_ids": prompt_ids,
                "response_ids": response_ids,
                "response_logprobs": response_logprobs,
                "prompt_text": prompt_text,
                "response_text": response_text,
            }
            self._turn_counts[session_id] = self._turn_counts.get(session_id, 0) + 1
            turn_num = self._turn_counts[session_id]
            turn_data["turn_num"] = turn_num

            logger.info("[local] MAIN session=%s turn=%d prompt_tokens=%d response_tokens=%d",
                        session_id, turn_num, len(prompt_ids), len(response_ids))
            self._buffer_record(session_id, turn_num, messages, prompt_text, response_text)
            self._pending_turn_data.setdefault(session_id, {})[turn_num] = turn_data
            self._maybe_submit_ready_samples(session_id)
        else:
            logger.info("[local] SIDE session=%s -> skipped (no training data)", session_id)

        if session_done:
            is_auto_session = session_id.startswith("local-")
            synthetic_next = {"role": "user", "content": "[end of conversation]"} if is_auto_session else None
            self._flush_pending_record(session_id, synthetic_next)
            self._maybe_submit_ready_samples(session_id, force_no_prm=True)
            eff = self._session_effective.pop(session_id, 0)
            self._turn_counts.pop(session_id, None)
            logger.info("[local] session=%s done -> cleaned up (effective_samples=%d)", session_id, eff)

        output["session_id"] = session_id
        return output

    # ------------------------------------------------- sample submission
    def _maybe_submit_ready_samples(self, session_id: str, force_no_prm: bool = False):
        prm_tasks = self._prm_tasks.get(session_id, {})
        pending = self._pending_turn_data.get(session_id, {})
        for turn_num in sorted(list(pending.keys())):
            task = prm_tasks.get(turn_num)
            if not self._prm_enabled:
                pass
            elif task is not None and not task.done():
                continue
            elif task is None and not force_no_prm:
                continue
            turn_data = pending.pop(turn_num)
            prm_result = None
            if task is not None and task.done():
                try:
                    prm_result = task.result()
                except Exception:
                    pass
                prm_tasks.pop(turn_num, None)
            self._submit_turn_sample(turn_data, session_id, prm_result)

    def _submit_turn_sample(self, turn_data: dict[str, Any], session_id: str, prm_result: dict | None):
        has_next_state = turn_data.get("has_next_state", False)
        score = prm_result["score"] if prm_result else 0.0
        exclude = not has_next_state or score == 0.0

        if exclude and has_next_state and self._session_effective.get(session_id, 0) == 0:
            exclude = False
            logger.info("[local] promoting session=%s turn with score=0 -> included "
                        "(at-least-one-effective-sample guarantee)", session_id)

        sample = RolloutSample(
            prompt_ids=turn_data["prompt_ids"],
            response_ids=turn_data["response_ids"],
            rollout_logprobs=turn_data["response_logprobs"],
            reward=score,
            exclude=exclude,
            session_id=session_id,
            turn=turn_data.get("turn_num", 0),
        )
        if not exclude:
            self._session_effective[session_id] = self._session_effective.get(session_id, 0) + 1

        logger.info("[local] buffered sample session=%s index=%d score=%.1f exclude=%s "
                    "prompt_len=%d response_len=%d", session_id, next(self._index_counter),
                    score, exclude, len(sample.prompt_ids), len(sample.response_ids))
        self.train_queue.put(sample)

    @staticmethod
    def _task_done_cb(task: asyncio.Task):
        if task.cancelled():
            return
        exc = task.exception()
        if exc is not None:
            logger.error("[local] background task failed: %s", exc, exc_info=exc)

    # ----------------------------------------------------------- streaming
    async def _stream_response(self, payload: dict[str, Any]):
        choice = payload.get("choices", [{}])[0]
        message = choice.get("message", {})
        delta = {"role": "assistant", "content": message.get("content", "") or ""}
        chunk_base = {
            "id": payload.get("id", ""),
            "object": "chat.completion.chunk",
            "created": payload.get("created", int(time.time())),
            "model": payload.get("model", ""),
            "session_id": payload.get("session_id", ""),
        }
        yield f"data: {json.dumps({**chunk_base, 'choices': [{'index': 0, 'delta': delta, 'finish_reason': None}]}, ensure_ascii=False)}\n\n"
        yield f"data: {json.dumps({**chunk_base, 'choices': [{'index': 0, 'delta': {}, 'finish_reason': 'stop'}]}, ensure_ascii=False)}\n\n"
        yield "data: [DONE]\n\n"


# ---------------------------------------------------------------- trainer

class TrainerThread(threading.Thread):
    """Pulls buffered RolloutSamples off the queue and runs a GRPO step
    once BATCH_SIZE have accumulated. Runs on the same GPU as generation —
    ModelManager's internal lock keeps the two from overlapping.
    """

    def __init__(self, model_manager: ModelManager, train_queue: "queue.Queue[RolloutSample]",
                 batch_size: int, ckpt_dir: str, log_path: str):
        super().__init__(daemon=True, name="trainer")
        self.model_manager = model_manager
        self.train_queue = train_queue
        self.batch_size = batch_size
        self.ckpt_dir = ckpt_dir
        self.log_path = log_path
        if self.log_path:
            os.makedirs(os.path.dirname(self.log_path), exist_ok=True)

    def run(self):
        buffer: list[RolloutSample] = []
        while True:
            buffer.append(self.train_queue.get())
            if len(buffer) < self.batch_size:
                continue
            batch, buffer = buffer, []
            logger.info(f"{_GREEN}[local] TRAIN batch of %d samples reached -> running GRPO step{_RESET}",
                        len(batch))
            try:
                stats = self.model_manager.train_step(batch)
            except Exception as e:
                logger.error("[local] train_step failed: %s", e, exc_info=True)
                continue
            logger.info(f"{_GREEN}[local] TRAIN step=%d policy_loss=%.4f kl=%.4f samples=%d/%d{_RESET}",
                        stats["step"], stats["policy_loss"], stats["kl"],
                        stats["samples_trained"], stats["samples_total"])
            if self.log_path:
                try:
                    with open(self.log_path, "a") as f:
                        f.write(json.dumps({**stats, "timestamp": time.strftime("%Y-%m-%d %H:%M:%S")}) + "\n")
                except OSError as e:
                    logger.warning("[local] failed to write train log: %s", e)
            if self.ckpt_dir:
                try:
                    self.model_manager.save_adapter(self.ckpt_dir)
                except Exception as e:
                    logger.error("[local] save_adapter failed: %s", e, exc_info=True)


# ------------------------------------------------------------------- wiring

BATCH_SIZE = int(os.environ.get("LOCAL_BATCH_SIZE", "8"))
CKPT_DIR = os.environ.get("LOCAL_CKPT_DIR", "./local/ckpt/qwen3-4b-local-rl")
TRAIN_LOG_PATH = os.environ.get("LOCAL_TRAIN_LOG", "./local/results/train_log.jsonl")

model_manager = ModelManager()
_train_queue: "queue.Queue[RolloutSample]" = queue.Queue()
_server = LocalOpenClawServer(model_manager, _train_queue)
_trainer = TrainerThread(model_manager, _train_queue, BATCH_SIZE, CKPT_DIR, TRAIN_LOG_PATH)
_trainer.start()

app = _server.app

logger.info(f"{_GREEN}{'=' * 70}\n"
            f"  [local] OpenClaw-RL single-GPU server ready\n"
            f"  listening on {_server.host}:{_server.port}\n"
            f"  training batch size: {BATCH_SIZE} (GRPO step fires every {BATCH_SIZE} scored turns)\n"
            f"  checkpoints: {CKPT_DIR}\n"
            f"{'=' * 70}{_RESET}")

if __name__ == "__main__":
    uvicorn.run(app, host=_server.host, port=_server.port, log_level="info")
